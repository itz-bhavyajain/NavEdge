import type { VisionQualityLabel } from '../vision/imageQuality';

export type MonitoringLevel =
  | 'FULL'
  | 'REDUCED_EYES'
  | 'REDUCED_MOUTH'
  | 'LIMITED'
  | 'UNAVAILABLE';

export interface DegradationInput {
  nowMs: number;
  faceDetected: boolean;
  faceLostDurationSec: number;
  qualityLabel: VisionQualityLabel;
  eyeRegionQuality: number; // 0..1
  mouthRegionQuality: number; // 0..1
  landmarkStability: number; // 0..1
  glareOnLenses: boolean;
  eyeCueDisagreement: boolean;
}

export interface DegradationOutput {
  level: MonitoringLevel;
  previousLevel: MonitoringLevel;
  transitioned: boolean;
  poorQualityDurationSec: number;
  firePoorQualityAdvisory: boolean;
  advisoryMessage: string | null;
  eyeHoldMultiplier: number; // 1.0 normal, 1.3 in REDUCED_EYES
  requireBothEyeCues: boolean;
  allowEyeUrgent: boolean;
  allowEyeAlerts: boolean;
  allowYawnAlerts: boolean;
  requireTwoYawnCues: boolean;
}

const ADVISORY_MESSAGE =
  'Driver monitoring limited (low light) — IR camera recommended [PROPOSED]';
const POOR_ADVISORY_HOLD_MS = 10_000;
const POOR_ADVISORY_COOLDOWN_MS = 180_000; // 3 minutes

export function classifyRawMonitoringLevel(input: DegradationInput): MonitoringLevel {
  if (!input.faceDetected && input.faceLostDurationSec >= 3.0 && input.qualityLabel === 'Poor') {
    return 'UNAVAILABLE';
  }

  const eyeUnreliable =
    input.eyeRegionQuality < 0.42 ||
    input.glareOnLenses ||
    (input.landmarkStability < 0.45 && input.eyeCueDisagreement);
  const mouthUnreliable = input.mouthRegionQuality < 0.42;

  if (eyeUnreliable && mouthUnreliable) {
    return 'LIMITED';
  }
  if (eyeUnreliable) {
    return 'REDUCED_EYES';
  }
  if (mouthUnreliable) {
    return 'REDUCED_MOUTH';
  }
  return 'FULL';
}

export class DegradationLadder {
  private level: MonitoringLevel = 'FULL';
  private candidateLevel: MonitoringLevel | null = null;
  private candidateSinceMs = 0;
  private poorSinceMs: number | null = null;
  private lastAdvisoryMs = -Infinity;
  private readonly hysteresisMs: number;

  constructor(hysteresisMs = 1200) {
    this.hysteresisMs = hysteresisMs;
  }

  update(input: DegradationInput): DegradationOutput {
    const rawLevel = classifyRawMonitoringLevel(input);
    const previousLevel = this.level;
    let transitioned = false;

    if (rawLevel === this.level) {
      this.candidateLevel = null;
    } else if (rawLevel === 'UNAVAILABLE') {
      // Face lost > 3s in poor light transitions immediately
      this.level = 'UNAVAILABLE';
      this.candidateLevel = null;
      transitioned = previousLevel !== 'UNAVAILABLE';
    } else {
      if (this.candidateLevel !== rawLevel) {
        this.candidateLevel = rawLevel;
        this.candidateSinceMs = input.nowMs;
      } else if (input.nowMs - this.candidateSinceMs >= this.hysteresisMs) {
        this.level = rawLevel;
        this.candidateLevel = null;
        transitioned = previousLevel !== rawLevel;
      }
    }

    // Track continuous Poor quality duration for 10s advisory with 3-min cooldown
    let firePoorQualityAdvisory = false;
    if (input.qualityLabel === 'Poor') {
      if (this.poorSinceMs === null) {
        this.poorSinceMs = input.nowMs;
      }
      const poorMs = input.nowMs - this.poorSinceMs;
      if (
        poorMs >= POOR_ADVISORY_HOLD_MS &&
        input.nowMs - this.lastAdvisoryMs >= POOR_ADVISORY_COOLDOWN_MS
      ) {
        this.lastAdvisoryMs = input.nowMs;
        firePoorQualityAdvisory = true;
      }
    } else {
      this.poorSinceMs = null;
    }

    const poorQualityDurationSec =
      this.poorSinceMs !== null ? (input.nowMs - this.poorSinceMs) / 1000 : 0;

    const isPoor = input.qualityLabel === 'Poor';
    const level = this.level;

    return {
      level,
      previousLevel,
      transitioned,
      poorQualityDurationSec,
      firePoorQualityAdvisory,
      advisoryMessage: firePoorQualityAdvisory ? ADVISORY_MESSAGE : null,
      eyeHoldMultiplier: level === 'REDUCED_EYES' || isPoor ? 1.3 : 1.0,
      requireBothEyeCues: level === 'REDUCED_EYES' || isPoor,
      allowEyeUrgent: level === 'FULL' || level === 'REDUCED_MOUTH' ? !isPoor : false,
      allowEyeAlerts: level !== 'LIMITED' && level !== 'UNAVAILABLE',
      allowYawnAlerts: level !== 'LIMITED' && level !== 'UNAVAILABLE',
      requireTwoYawnCues: level === 'REDUCED_MOUTH' || isPoor,
    };
  }

  getLevel(): MonitoringLevel {
    return this.level;
  }

  reset(): void {
    this.level = 'FULL';
    this.candidateLevel = null;
    this.candidateSinceMs = 0;
    this.poorSinceMs = null;
    this.lastAdvisoryMs = -Infinity;
  }
}
