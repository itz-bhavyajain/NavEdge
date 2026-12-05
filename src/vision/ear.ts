import { LEFT_EYE_EAR_INDICES, RIGHT_EYE_EAR_INDICES, type Point2D } from './landmarkIndices';
import type { EyeFusionMode } from '../types/edge';
import {
  BLINK_BLENDSHAPE_AGREEMENT,
  EYE_CLOSED_DEBOUNCE_MS,
  EYE_REOPEN_HYSTERESIS_OFFSET,
} from '../engine/thresholds';

function dist2D(a: Point2D, b: Point2D, aspectRatio: number): number {
  const dx = (a.x - b.x) * aspectRatio;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Compute Eye Aspect Ratio (EAR) for 6 ordered eye landmarks:
 * [p1(outer), p2(upper-outer), p3(upper-inner), p4(inner), p5(lower-inner), p6(lower-outer)]
 * Formula: (|p2 - p6| + |p3 - p5|) / (2 * |p1 - p4|)
 */
export function computeSingleEyeEar(
  landmarks: readonly Point2D[],
  indices: readonly [number, number, number, number, number, number],
  aspectRatio = 16 / 9,
): number {
  const p1 = landmarks[indices[0]];
  const p2 = landmarks[indices[1]];
  const p3 = landmarks[indices[2]];
  const p4 = landmarks[indices[3]];
  const p5 = landmarks[indices[4]];
  const p6 = landmarks[indices[5]];

  if (!p1 || !p2 || !p3 || !p4 || !p5 || !p6) return 0;

  const horizontal = dist2D(p1, p4, aspectRatio);
  if (horizontal < 1e-6) return 0;

  const vertical1 = dist2D(p2, p6, aspectRatio);
  const vertical2 = dist2D(p3, p5, aspectRatio);

  return (vertical1 + vertical2) / (2 * horizontal);
}

export interface EarMetrics {
  leftEar: number;
  rightEar: number;
  avgEar: number;
  opennessRatio: number;
  blinkBlendshape: number;
  landmarksUnreliable: boolean;
  eyeClosed: boolean;
}

export interface EarFusionOptions {
  opennessRatioThreshold: number;
  leftBaseline: number;
  rightBaseline: number;
  fusionMode: EyeFusionMode;
  blinkBlendshapeThreshold?: number;
  glareDetected?: boolean;
  lowLightOrGlasses?: boolean;
  prevRawAvgEar?: number | null;
}

/**
 * Pure fusion decision for eye closure supporting AND / OR / BLENDSHAPE_ONLY / EAR_ONLY,
 * relative openness (EAR / personal baseline), >40% jump unreliability fallback, and glare weighting.
 */
export function evaluateEyeClosureFusion(params: {
  leftEar: number;
  rightEar: number;
  smoothedAvgEar: number;
  eyeBlinkLeft: number;
  eyeBlinkRight: number;
  options: EarFusionOptions;
}): EarMetrics {
  const { leftEar, rightEar, smoothedAvgEar, eyeBlinkLeft, eyeBlinkRight, options } = params;
  const rawAvgEar = (leftEar + rightEar) / 2;
  const leftBase = Math.max(0.08, options.leftBaseline);
  const rightBase = Math.max(0.08, options.rightBaseline);
  const avgBase = (leftBase + rightBase) / 2;

  // Relative openness per eye, then averaged (uses smoothed EAR ratio for stability)
  const rawOpenness = (leftEar / leftBase + rightEar / rightBase) / 2;
  const smoothedOpenness = smoothedAvgEar / avgBase;
  const opennessRatio = Number.isFinite(smoothedOpenness) ? smoothedOpenness : rawOpenness;

  const blinkBlendshape = (eyeBlinkLeft + eyeBlinkRight) / 2;
  const blendThresh = options.blinkBlendshapeThreshold ?? BLINK_BLENDSHAPE_AGREEMENT;

  // Detect unreliable landmarks (> 40% frame-to-frame EAR jump)
  const prev = options.prevRawAvgEar;
  const landmarksUnreliable =
    prev !== undefined && prev !== null && prev > 0.05
      ? Math.abs(rawAvgEar - prev) / prev > 0.4
      : false;

  const earSaysClosed = opennessRatio < options.opennessRatioThreshold;
  const blendSaysClosed = blinkBlendshape > blendThresh;

  let eyeClosed = false;
  if (landmarksUnreliable) {
    eyeClosed = options.lowLightOrGlasses
      ? blendSaysClosed || opennessRatio < options.opennessRatioThreshold - 0.12
      : blendSaysClosed;
  } else if (options.glareDetected) {
    // Glare detected over lens: weight blendshape heavily
    eyeClosed = blinkBlendshape > blendThresh || (earSaysClosed && blinkBlendshape > 0.28);
  } else if (options.lowLightOrGlasses && options.fusionMode === 'AND') {
    // Low/medium light with normal eyeglasses: blendshape often hovers 0.30-0.50 during closure
    eyeClosed =
      (earSaysClosed && blinkBlendshape > 0.3) ||
      opennessRatio < options.opennessRatioThreshold - 0.08 ||
      blinkBlendshape > 0.5;
  } else {
    switch (options.fusionMode) {
      case 'AND':
        // Both agree on gentle closure, OR decisive geometric/blendshape closure
        eyeClosed =
          (earSaysClosed && blendSaysClosed) ||
          opennessRatio < options.opennessRatioThreshold - 0.14 ||
          blinkBlendshape > 0.62;
        break;
      case 'OR':
        eyeClosed = earSaysClosed || blendSaysClosed;
        break;
      case 'BLENDSHAPE_ONLY':
        eyeClosed = blendSaysClosed;
        break;
      case 'EAR_ONLY':
        eyeClosed = earSaysClosed;
        break;
    }
  }

  return {
    leftEar,
    rightEar,
    avgEar: smoothedAvgEar,
    opennessRatio,
    blinkBlendshape,
    landmarksUnreliable,
    eyeClosed,
  };
}

/**
 * Convenience wrapper used on raw landmarks (or unit tests).
 */
export function computeEarMetrics(
  landmarks: readonly Point2D[],
  aspectRatio: number,
  eyeBlinkLeft: number,
  eyeBlinkRight: number,
  options: EarFusionOptions,
): EarMetrics {
  const leftEar = computeSingleEyeEar(landmarks, LEFT_EYE_EAR_INDICES, aspectRatio);
  const rightEar = computeSingleEyeEar(landmarks, RIGHT_EYE_EAR_INDICES, aspectRatio);
  const avgEar = (leftEar + rightEar) / 2;
  return evaluateEyeClosureFusion({
    leftEar,
    rightEar,
    smoothedAvgEar: avgEar,
    eyeBlinkLeft,
    eyeBlinkRight,
    options,
  });
}

/**
 * Time-based hysteresis for eye closure & fast reopen (frame-rate independent):
 * - Mark closed when candidateClosed holds for >= 65 ms (or 2nd sample if no timestamp passed)
 * - Mark open immediately when opennessRatio > threshold + 0.08
 */
export class EyeClosureHysteresis {
  private closed = false;
  private candidateStartMs: number | null = null;

  update(
    candidateClosed: boolean,
    opennessRatio: number,
    opennessThreshold: number,
    fusionMode: EyeFusionMode,
    timestampMs?: number,
  ): boolean {
    const now = timestampMs ?? performance.now();

    if (!this.closed) {
      if (candidateClosed) {
        if (this.candidateStartMs === null) {
          this.candidateStartMs = now;
        } else if (now - this.candidateStartMs >= EYE_CLOSED_DEBOUNCE_MS) {
          this.closed = true;
        }
      } else {
        this.candidateStartMs = null;
      }
      return this.closed;
    }

    const reopenByOpenness =
      fusionMode !== 'BLENDSHAPE_ONLY' &&
      opennessRatio > opennessThreshold + EYE_REOPEN_HYSTERESIS_OFFSET;
    const reopenByFusion = !candidateClosed && fusionMode === 'BLENDSHAPE_ONLY';

    if (reopenByOpenness || reopenByFusion || !candidateClosed) {
      this.closed = false;
      this.candidateStartMs = null;
    }
    return this.closed;
  }

  reset(): void {
    this.closed = false;
    this.candidateStartMs = null;
  }
}
