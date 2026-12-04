import {
  LEFT_EYE_EAR_INDICES,
  MOUTH_CONTOUR,
  MOUTH_MAR_INDICES,
  RIGHT_EYE_EAR_INDICES,
  type Point2D,
} from './landmarkIndices';
import { HAND_THRESHOLDS } from '../engine/thresholds';

export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [0, 9], [9, 10], [10, 11], [11, 12],
  [0, 13], [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
  [5, 9], [9, 13], [13, 17],
];

const KEY_HAND_POINTS = [0, 4, 8, 9, 12, 16, 20] as const;
const LEFT_EAR_CHEEK_INDICES = [234, 93, 132] as const;
const RIGHT_EAR_CHEEK_INDICES = [454, 323, 361] as const;

export interface Box {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export function computeBox(points: readonly Point2D[], padRatio: number): Box | null {
  if (points.length === 0) return null;
  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const w = Math.max(0.02, maxX - minX);
  const h = Math.max(0.02, maxY - minY);
  return {
    minX: minX - w * padRatio,
    maxX: maxX + w * padRatio,
    minY: minY - h * padRatio,
    maxY: maxY + h * padRatio,
  };
}

function inBox(p: Point2D, b: Box): boolean {
  return p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;
}

function boxOverlapRatio(handBox: Box, targetBox: Box): number {
  const ixMin = Math.max(handBox.minX, targetBox.minX);
  const ixMax = Math.min(handBox.maxX, targetBox.maxX);
  const iyMin = Math.max(handBox.minY, targetBox.minY);
  const iyMax = Math.min(handBox.maxY, targetBox.maxY);
  if (ixMax <= ixMin || iyMax <= iyMin) return 0;

  const interArea = (ixMax - ixMin) * (iyMax - iyMin);
  const handArea = Math.max(1e-5, (handBox.maxX - handBox.minX) * (handBox.maxY - handBox.minY));
  return interArea / handArea;
}

function handOverlapsBox(hand: readonly Point2D[], targetBox: Box | null): { overlaps: boolean; ratio: number } {
  if (!targetBox || hand.length === 0) return { overlaps: false, ratio: 0 };
  const handBox = computeBox(hand, 0);
  const ratio = handBox ? boxOverlapRatio(handBox, targetBox) : 0;
  if (ratio >= HAND_THRESHOLDS.boxOverlapMinRatio) {
    return { overlaps: true, ratio };
  }
  for (const idx of KEY_HAND_POINTS) {
    const pt = hand[idx];
    if (pt && inBox(pt, targetBox)) return { overlaps: true, ratio };
  }
  return { overlaps: false, ratio };
}

function handLandmarkBelow(hands: ReadonlyArray<readonly Point2D[]>, yLimit: number): boolean {
  for (const h of hands) {
    const wrist = h[0];
    const palm = h[9];
    const indexTip = h[8];
    const middleTip = h[12];
    const palmBelow = Boolean((wrist && wrist.y > yLimit) || (palm && palm.y > yLimit));
    const fingersBelow = Boolean(
      (!indexTip || indexTip.y > yLimit - 0.05) && (!middleTip || middleTip.y > yLimit - 0.05),
    );
    if (palmBelow && fingersBelow) return true;
  }
  return false;
}

export interface HandSpatialFlags {
  handDetected: boolean;
  handOverMouthRaw: boolean;
  handNearEyeRaw: boolean;
  eyeOverlapRatio: number;
  handNearEarRaw: boolean;
  handInLowerFrame: boolean;
  handNearFace: boolean;
  faceBox: Box | null;
}

export function analyzeHandFaceSpatial(
  faceLandmarks: readonly Point2D[] | null,
  hands: ReadonlyArray<readonly Point2D[]>,
  lastKnownFaceBox: Box | null = null,
): HandSpatialFlags {
  const allHandPts = hands.flat();
  if (allHandPts.length === 0) {
    return {
      handDetected: false,
      handOverMouthRaw: false,
      handNearEyeRaw: false,
      eyeOverlapRatio: 0,
      handNearEarRaw: false,
      handInLowerFrame: false,
      handNearFace: false,
      faceBox: null,
    };
  }

  const handInLowerFrame = allHandPts.some((p) => p.y > 0.62);

  if (!faceLandmarks || faceLandmarks.length === 0) {
    const handNearFace = lastKnownFaceBox
      ? hands.some((h) => handOverlapsBox(h, lastKnownFaceBox).overlaps)
      : allHandPts.some((p) => p.y < 0.78 && p.x > 0.15 && p.x < 0.85);

    let handNearEarRaw = false;
    if (lastKnownFaceBox) {
      const fw = lastKnownFaceBox.maxX - lastKnownFaceBox.minX;
      const fh = lastKnownFaceBox.maxY - lastKnownFaceBox.minY;
      const leftSide: Box = {
        minX: lastKnownFaceBox.minX - fw * 0.45,
        maxX: lastKnownFaceBox.minX + fw * 0.25,
        minY: lastKnownFaceBox.minY + fh * 0.25,
        maxY: lastKnownFaceBox.minY + fh * 0.9,
      };
      const rightSide: Box = {
        minX: lastKnownFaceBox.maxX - fw * 0.25,
        maxX: lastKnownFaceBox.maxX + fw * 0.45,
        minY: lastKnownFaceBox.minY + fh * 0.25,
        maxY: lastKnownFaceBox.minY + fh * 0.9,
      };
      handNearEarRaw = hands.some(
        (h) => handOverlapsBox(h, leftSide).overlaps || handOverlapsBox(h, rightSide).overlaps,
      );
    } else {
      handNearEarRaw = allHandPts.some((p) => (p.x < 0.35 || p.x > 0.65) && p.y > 0.2 && p.y < 0.78);
    }

    return {
      handDetected: true,
      handOverMouthRaw: false,
      handNearEyeRaw: false,
      eyeOverlapRatio: 0,
      handNearEarRaw,
      handInLowerFrame,
      handNearFace,
      faceBox: null,
    };
  }

  const mouthPts = MOUTH_CONTOUR.map((i) => faceLandmarks[i]).filter((p): p is Point2D => Boolean(p));
  const mouthBox = computeBox(mouthPts, HAND_THRESHOLDS.mouthBoxPaddingRatio);

  const eyePts = [...LEFT_EYE_EAR_INDICES, ...RIGHT_EYE_EAR_INDICES]
    .map((i) => faceLandmarks[i])
    .filter((p): p is Point2D => Boolean(p));
  const eyeBox = computeBox(eyePts, HAND_THRESHOLDS.eyeBoxPaddingRatio);

  const faceBox = computeBox(faceLandmarks, 0.2);

  const leftEarPts = LEFT_EAR_CHEEK_INDICES.map((i) => faceLandmarks[i]).filter((p): p is Point2D => Boolean(p));
  const rightEarPts = RIGHT_EAR_CHEEK_INDICES.map((i) => faceLandmarks[i]).filter((p): p is Point2D => Boolean(p));
  const leftEarBox = computeBox(leftEarPts, HAND_THRESHOLDS.earBoxPaddingRatio);
  const rightEarBox = computeBox(rightEarPts, HAND_THRESHOLDS.earBoxPaddingRatio);
  // Extend ear boxes slightly downward to cover phone-to-jaw/ear grips
  if (leftEarBox) leftEarBox.maxY += 0.08;
  if (rightEarBox) rightEarBox.maxY += 0.08;

  const handOverMouthRaw = hands.some((h) => handOverlapsBox(h, mouthBox).overlaps);

  let handNearEyeRaw = false;
  let maxEyeOverlap = 0;
  for (const h of hands) {
    const res = handOverlapsBox(h, eyeBox);
    if (res.overlaps) handNearEyeRaw = true;
    if (res.ratio > maxEyeOverlap) maxEyeOverlap = res.ratio;
  }

  const handNearEarRaw =
    !handOverMouthRaw &&
    hands.some(
      (h) => handOverlapsBox(h, leftEarBox).overlaps || handOverlapsBox(h, rightEarBox).overlaps,
    );
  const handNearFace = hands.some((h) => handOverlapsBox(h, faceBox).overlaps);

  // Phone-in-hand posture zone: hand below mouth/chin level (chest/steering area)
  // and NOT overlapping mouth, eyes, or upper/mid face (prevents hand-over-mouth yawn from triggering Phone Use)
  const mouthBottomY = mouthBox ? mouthBox.maxY : 0.62;
  const palmOrWrist = handLandmarkBelow(hands, mouthBottomY + 0.04);
  const handInPhoneZone =
    !handOverMouthRaw &&
    !handNearEyeRaw &&
    !handNearEarRaw &&
    palmOrWrist;

  return {
    handDetected: true,
    handOverMouthRaw,
    handNearEyeRaw,
    eyeOverlapRatio: maxEyeOverlap,
    handNearEarRaw,
    handInLowerFrame: handInLowerFrame || handInPhoneZone,
    handNearFace,
    faceBox,
  };
}

/**
 * Checks if face centre is > 20% off-centre or cropped at frame edge.
 */
export function isFaceOffCenterOrCropped(faceBox: Box | null): boolean {
  if (!faceBox) return false;
  const cx = (faceBox.minX + faceBox.maxX) / 2;
  const cy = (faceBox.minY + faceBox.maxY) / 2;
  const offCenter = Math.abs(cx - 0.5) > 0.2 || Math.abs(cy - 0.5) > 0.2;
  const cropped =
    faceBox.minX < 0.02 || faceBox.maxX > 0.98 || faceBox.minY < 0.02 || faceBox.maxY > 0.98;
  return offCenter || cropped;
}

/**
 * Tracks whether a detected hand is actively moving/approaching (not static > 2s).
 */
export class HandMotionTracker {
  private lastCenter: Point2D | null = null;
  private lastMovedMs = -Infinity;

  update(hands: ReadonlyArray<readonly Point2D[]>, timestampMs: number): boolean {
    const first = hands[0];
    if (!first || first.length === 0) {
      this.lastCenter = null;
      return false;
    }
    const cx = first.reduce((s, p) => s + p.x, 0) / first.length;
    const cy = first.reduce((s, p) => s + p.y, 0) / first.length;

    if (!this.lastCenter) {
      this.lastCenter = { x: cx, y: cy };
      this.lastMovedMs = timestampMs;
      return true;
    }

    const dist = Math.hypot(cx - this.lastCenter.x, cy - this.lastCenter.y);
    if (dist > 0.006) {
      this.lastCenter = { x: cx, y: cy };
      this.lastMovedMs = timestampMs;
    }
    return timestampMs - this.lastMovedMs <= 2000;
  }

  reset(): void {
    this.lastCenter = null;
    this.lastMovedMs = -Infinity;
  }
}

export class HandTemporalHold {
  private lastHands: Point2D[][] = [];
  private lastScore = 0;
  private lastSeenMs = -Infinity;

  update(
    hands: Point2D[][],
    timestampMs: number,
    score = 1,
    holdMs: number = HAND_THRESHOLDS.temporalHoldMs,
  ): { hands: Point2D[][]; score: number } {
    if (hands.length > 0) {
      this.lastHands = hands;
      this.lastScore = score;
      this.lastSeenMs = timestampMs;
      return { hands, score };
    }
    if (timestampMs - this.lastSeenMs <= holdMs) {
      return { hands: this.lastHands, score: this.lastScore };
    }
    this.lastHands = [];
    this.lastScore = 0;
    return { hands: [], score: 0 };
  }

  reset(): void {
    this.lastHands = [];
    this.lastScore = 0;
    this.lastSeenMs = -Infinity;
  }
}

export class MouthDisturbanceTracker {
  private prevTop: Point2D | null = null;
  private prevBottom: Point2D | null = null;

  update(landmarks: readonly Point2D[] | null): boolean {
    if (!landmarks) {
      this.prevTop = null;
      this.prevBottom = null;
      return false;
    }
    const top = landmarks[MOUTH_MAR_INDICES.top];
    const bottom = landmarks[MOUTH_MAR_INDICES.bottom];
    if (!top || !bottom) return false;

    let disturbed = false;
    if (this.prevTop && this.prevBottom) {
      const dTop = Math.hypot(top.x - this.prevTop.x, top.y - this.prevTop.y);
      const dBot = Math.hypot(bottom.x - this.prevBottom.x, bottom.y - this.prevBottom.y);
      disturbed = dTop > 0.035 || dBot > 0.035;
    }
    this.prevTop = { x: top.x, y: top.y };
    this.prevBottom = { x: bottom.x, y: bottom.y };
    return disturbed;
  }

  reset(): void {
    this.prevTop = null;
    this.prevBottom = null;
  }
}

/**
 * Time-based mouth occlusion tracker (80 ms debounce).
 */
export class MouthOcclusionTracker {
  private startMs: number | null = null;
  private occluded = false;

  update(handOverMouthRaw: boolean, mouthDisturbedWithHand = false, timestampMs?: number): boolean {
    const now = timestampMs ?? performance.now();
    if (handOverMouthRaw || mouthDisturbedWithHand) {
      if (this.startMs === null) {
        this.startMs = now;
      } else if (now - this.startMs >= HAND_THRESHOLDS.occlusionDebounceMs) {
        this.occluded = true;
      }
    } else {
      this.startMs = null;
      this.occluded = false;
    }
    return this.occluded;
  }

  reset(): void {
    this.startMs = null;
    this.occluded = false;
  }
}

/**
 * Time-based eyes occlusion tracker (80 ms debounce).
 */
export class EyesOcclusionTracker {
  private startMs: number | null = null;
  private occluded = false;

  update(
    handNearEyeRaw: boolean,
    eyeLandmarksUnstableWhileHandNear = false,
    timestampMs?: number,
  ): boolean {
    const now = timestampMs ?? performance.now();
    if (handNearEyeRaw || eyeLandmarksUnstableWhileHandNear) {
      if (this.startMs === null) {
        this.startMs = now;
      } else if (now - this.startMs >= HAND_THRESHOLDS.occlusionDebounceMs) {
        this.occluded = true;
      }
    } else {
      this.startMs = null;
      this.occluded = false;
    }
    return this.occluded;
  }

  reset(): void {
    this.startMs = null;
    this.occluded = false;
  }
}
