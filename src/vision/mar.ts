import { MOUTH_MAR_INDICES, type Point2D } from './landmarkIndices';
import { YAWN_THRESHOLDS } from '../engine/thresholds';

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
  const mouthOpen = jawOpen > jawOpenThreshold || mar > marThreshold;
  return { mar, jawOpen, mouthOpen };
}

export interface YawnDetectorResult {
  isYawning: boolean;
  isDetecting: boolean;
  progress: number; // 0..1
  yawnTriggered: boolean;
  rejectedAsTalking: boolean;
  openDurationSec: number;
}

/**
 * Distinguishes genuine sustained yawns (>= 0.8s default) from talking
 * (rapid open/close transitions: > 3 transitions in the last 1.5 seconds).
 */
export class YawnDetector {
  private openStartMs: number | null = null;
  private wasOpen = false;
  private transitionTimestamps: number[] = [];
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

  update(mouthOpen: boolean, timestampMs: number): YawnDetectorResult {
    // Prune transition timestamps older than 1.5s so a yawn after talking is not blocked
    const cutoff = timestampMs - this.talkingWindowMs;
    while (this.transitionTimestamps.length > 0 && this.transitionTimestamps[0]! < cutoff) {
      this.transitionTimestamps.shift();
    }

    if (mouthOpen !== this.wasOpen) {
      this.transitionTimestamps.push(timestampMs);
      this.wasOpen = mouthOpen;
    }

    const talkingOscillation =
      this.transitionTimestamps.length > YAWN_THRESHOLDS.talkingMaxTransitions;

    if (!mouthOpen) {
      this.openStartMs = null;
      this.yawnFiredForCurrentOpen = false;
      return {
        isYawning: false,
        isDetecting: false,
        progress: 0,
        yawnTriggered: false,
        rejectedAsTalking: false,
        openDurationSec: 0,
      };
    }

    if (this.openStartMs === null) {
      this.openStartMs = timestampMs;
    }

    const openMs = timestampMs - this.openStartMs;
    const openDurationSec = openMs / 1000;

    if (talkingOscillation) {
      return {
        isYawning: false,
        isDetecting: false,
        progress: 0,
        yawnTriggered: false,
        rejectedAsTalking: openMs >= this.minYawnDurationMs,
        openDurationSec,
      };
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
      openDurationSec,
    };
  }

  reset(): void {
    this.openStartMs = null;
    this.wasOpen = false;
    this.transitionTimestamps = [];
    this.yawnFiredForCurrentOpen = false;
  }
}
