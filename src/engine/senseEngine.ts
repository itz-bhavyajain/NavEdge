import type { AlertLevel } from '../types/edge';

export interface OverspeedEvalInput {
  speedKmh: number;
  limitKmh: number;
  durationSec: number;
}

/**
 * Pure [SIMULATED OBD/IMU] overspeed evaluator:
 * - > limit + 10% for >= 4s -> CHIME
 * - > limit + 20% for >= 4s -> VOICE
 * - Never URGENT
 */
export function evaluateOverspeedAlert(input: OverspeedEvalInput): AlertLevel | null {
  const { speedKmh, limitKmh, durationSec } = input;
  if (limitKmh <= 0 || durationSec < 4.0) return null;
  if (speedKmh > limitKmh * 1.2) return 'VOICE';
  if (speedKmh > limitKmh * 1.1) return 'CHIME';
  return null;
}

/**
 * Classifies hard braking (ax < -5 m/s^2) as rewarded defensive braking
 * when a forward hazard/TTC risk is present, or harsh braking otherwise.
 */
export function classifyHardBraking(
  axMps2: number,
  hazardAhead: boolean,
): 'NONE' | 'DEFENSIVE_REWARDED' | 'HARSH_BRAKING' {
  if (axMps2 >= -5.0) return 'NONE';
  return hazardAhead ? 'DEFENSIVE_REWARDED' : 'HARSH_BRAKING';
}

export interface LaneDriftInput {
  lateralOffsetNorm: number; // 0 = center, >= 0.45 = drifting over lane edge
  driftDurationSec: number;
  turnSignalActive: boolean;
  yawRateDegPerSec: number;
}

export function evaluateLaneDrift(input: LaneDriftInput): {
  alert: boolean;
  suppressed: boolean;
  reason: string;
} {
  const { lateralOffsetNorm, driftDurationSec, turnSignalActive, yawRateDegPerSec } = input;
  if (Math.abs(lateralOffsetNorm) < 0.45) {
    return { alert: false, suppressed: false, reason: 'Centered in lane' };
  }
  if (turnSignalActive) {
    return {
      alert: false,
      suppressed: true,
      reason: 'Lane drift SUPPRESSED: turn signal active',
    };
  }
  if (Math.abs(yawRateDegPerSec) > 8.0) {
    return {
      alert: false,
      suppressed: true,
      reason: `Lane drift SUPPRESSED: intentional IMU turn (${Math.abs(yawRateDegPerSec).toFixed(1)}°/s)`,
    };
  }
  if (driftDurationSec >= 1.5) {
    return {
      alert: true,
      suppressed: false,
      reason: 'Unsignalled lane drift >= 1.5 s',
    };
  }
  return { alert: false, suppressed: false, reason: 'Tracking lane offset' };
}
