import { MOUTH_MAR_INDICES, type Point2D } from './landmarkIndices';
import { YAWN_THRESHOLDS } from '../engine/thresholds';

export function computeMouthWidth(landmarks: readonly Point2D[], aspectRatio = 16 / 9): number {
  const left = landmarks[MOUTH_MAR_INDICES.left];
  const right = landmarks[MOUTH_MAR_INDICES.right];
  if (!left || !right) return 0;
  return Math.hypot((left.x - right.x) * aspectRatio, left.y - right.y);
}

export function computeMar(landmarks: readonly Point2D[], aspectRatio = 16 / 9): number {
  const top = landmarks[MOUTH_MAR_INDICES.top];
  const bottom = landmarks[MOUTH_MAR_INDICES.bottom];
  const left = landmarks[MOUTH_MAR_INDICES.left];
  const right = landmarks[MOUTH_MAR_INDICES.right];

  if (!top || !bottom || !left || !right) return 0;

  const width = Math.hypot((left.x - right.x) * aspectRatio, left.y - right.y);
  if (width < 1e-6) return 0;

  const height = Math.hypot((top.x - bottom.x) * aspectRatio, top.y - bottom.y);
  return height / width;
}

export interface MarMetrics {
  mar: number;
  jawOpen: number;
  mouthOpen: boolean;
}

export function computeMarMetrics(
  landmarks: readonly Point2D[],
  aspectRatio: number,
  jawOpen: number,
  marThreshold: number = YAWN_THRESHOLDS.defaultMarThreshold,
  jawOpenThreshold: number = YAWN_THRESHOLDS.jawOpenTrigger,
): MarMetrics {
  const mar = computeMar(landmarks, aspectRatio);
  const mouthOpen = jawOpen >= jawOpenThreshold || mar > marThreshold;
  return { mar, jawOpen, mouthOpen };
}

export interface YawnDetectorOptions {
  jawOpen?: number;
  mouthWidth?: number;
  isSpeechActive?: boolean;
}

export interface YawnDetectorResult {
  isYawning: boolean;
  isDetecting: boolean;
  progress: number; // 0..1
  yawnTriggered: boolean;
  rejectedAsTalking: boolean;
  suppressedBySpeech: boolean;
  openDurationSec: number;
}

interface JawSample {
  t: number;
  jawOpen: number;
  mouthWidth?: number;
}

/**
 * Distinguishes genuine sustained yawns (>= 1.1s default) from talking:
 * - Rejects rapid open/close transitions (> 3 in 1.5s) AND rapid jawOpen oscillation
 * - Applies audio-visual talking gate when YAMNet speech is active unless
 *   an unmistakable sustained ultra-wide yawn (jawOpen >= 0.68 for >= 1.3s) occurs.
 */
export class YawnDetector {
  private openStartMs: number | null = null;
  private wideSpeechStartMs: number | null = null;
  private wasOpen = false;
  private transitionTimestamps: number[] = [];
  private jawSamples: JawSample[] = [];
  private yawnFiredForCurrentOpen = false;
  private readonly minYawnDurationMs: number;
  private readonly talkingWindowMs: number;

  constructor(
    minYawnDurationMs = YAWN_THRESHOLDS.minDurationSec * 1000,
    talkingWindowMs = YAWN_THRESHOLDS.talkingWindowMs,
  ) {
    this.minYawnDurationMs = minYawnDurationMs;
    this.talkingWindowMs = talkingWindowMs;
  }

  private countJawReversals(): number {
    if (this.jawSamples.length < 3) return 0;
    let reversals = 0;
    let lastDir = 0;
    let anchor = this.jawSamples[0]!.jawOpen;
    for (let i = 1; i < this.jawSamples.length; i++) {
      const val = this.jawSamples[i]!.jawOpen;
      const diff = val - anchor;
      if (Math.abs(diff) >= YAWN_THRESHOLDS.talkingJawDeltaMin) {
        const dir = diff > 0 ? 1 : -1;
        if (lastDir !== 0 && dir !== lastDir) {
          reversals++;
        }
        lastDir = dir;
        anchor = val;
      }
    }
    return reversals;
  }

  private isMouthWidthSteady(): boolean {
    const widths = this.jawSamples
      .map((s) => s.mouthWidth)
      .filter((w): w is number => typeof w === 'number' && w > 0);
    if (widths.length < 2) return true;
    const minW = Math.min(...widths);
    const maxW = Math.max(...widths);
    const avgW = widths.reduce((a, b) => a + b, 0) / widths.length;
    return (maxW - minW) / Math.max(1e-6, avgW) <= YAWN_THRESHOLDS.speechOverrideMaxWidthSpread;
  }

  update(
    mouthOpen: boolean,
    timestampMs: number,
    options?: YawnDetectorOptions,
  ): YawnDetectorResult {
    // Prune samples older than 1.5s so a yawn after talking is not blocked
    const cutoff = timestampMs - this.talkingWindowMs;
    while (this.transitionTimestamps.length > 0 && this.transitionTimestamps[0]! < cutoff) {
      this.transitionTimestamps.shift();
    }
    while (this.jawSamples.length > 0 && this.jawSamples[0]!.t < cutoff) {
      this.jawSamples.shift();
    }

    if (mouthOpen !== this.wasOpen) {
      this.transitionTimestamps.push(timestampMs);
      this.wasOpen = mouthOpen;
    }

    if (typeof options?.jawOpen === 'number') {
      this.jawSamples.push({
        t: timestampMs,
        jawOpen: options.jawOpen,
        mouthWidth: options.mouthWidth,
      });
    }

    const talkingOscillation =
      this.transitionTimestamps.length > YAWN_THRESHOLDS.talkingMaxTransitions ||
      this.countJawReversals() > YAWN_THRESHOLDS.talkingMaxJawReversals;

    if (!mouthOpen) {
      this.openStartMs = null;
      this.wideSpeechStartMs = null;
      this.yawnFiredForCurrentOpen = false;
      return {
        isYawning: false,
        isDetecting: false,
        progress: 0,
        yawnTriggered: false,
        rejectedAsTalking: false,
        suppressedBySpeech: false,
        openDurationSec: 0,
      };
    }

    if (this.openStartMs === null) {
      this.openStartMs = timestampMs;
    }

    const openMs = timestampMs - this.openStartMs;
    const openDurationSec = openMs / 1000;

    if (talkingOscillation) {
      this.wideSpeechStartMs = null;
      return {
        isYawning: false,
        isDetecting: false,
        progress: 0,
        yawnTriggered: false,
        rejectedAsTalking: openMs >= this.minYawnDurationMs,
        suppressedBySpeech: false,
        openDurationSec,
      };
    }

    const isSpeechActive = Boolean(options?.isSpeechActive);
    if (isSpeechActive) {
      const jawOpen = options?.jawOpen ?? 0;
      if (jawOpen >= YAWN_THRESHOLDS.speechOverrideJawOpen) {
        if (this.wideSpeechStartMs === null) {
          this.wideSpeechStartMs = timestampMs;
        }
      } else {
        this.wideSpeechStartMs = null;
      }

      const wideHoldMs =
        this.wideSpeechStartMs !== null ? timestampMs - this.wideSpeechStartMs : 0;
      const overrideConfirmed =
        wideHoldMs >= YAWN_THRESHOLDS.speechOverrideMinDurationSec * 1000 &&
        this.isMouthWidthSteady();

      if (!overrideConfirmed) {
        return {
          isYawning: false,
          isDetecting: false,
          progress: 0,
          yawnTriggered: false,
          rejectedAsTalking: openMs >= 350,
          suppressedBySpeech: openMs >= 350,
          openDurationSec,
        };
      }
    } else {
      this.wideSpeechStartMs = null;
    }

    const progress = Math.min(1, Math.max(0, openMs / this.minYawnDurationMs));
    const isYawning = openMs >= this.minYawnDurationMs;
    let yawnTriggered = false;
    if (isYawning && !this.yawnFiredForCurrentOpen) {
      this.yawnFiredForCurrentOpen = true;
      yawnTriggered = true;
    }

    return {
      isYawning,
      isDetecting: !isYawning && openMs > 100,
      progress,
      yawnTriggered,
      rejectedAsTalking: false,
      suppressedBySpeech: false,
      openDurationSec,
    };
  }

  reset(): void {
    this.openStartMs = null;
    this.wideSpeechStartMs = null;
    this.wasOpen = false;
    this.transitionTimestamps = [];
    this.jawSamples = [];
    this.yawnFiredForCurrentOpen = false;
  }
}
