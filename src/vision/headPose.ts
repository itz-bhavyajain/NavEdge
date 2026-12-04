import { NOSE_TIP_INDEX, type Point2D } from './landmarkIndices';

export interface HeadPose {
  yaw: number;   // degrees: positive = turning right (in unmirrored camera space)
  pitch: number; // degrees: positive = looking down
  roll: number;  // degrees: positive = tilting head
}

const RAD_TO_DEG = 180 / Math.PI;
const LEFT_FACE_CONTOUR_INDEX = 234;
const RIGHT_FACE_CONTOUR_INDEX = 454;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Decomposes a 4x4 column-major MediaPipe facialTransformationMatrix into Euler angles (deg).
 */
export function decomposeTransformationMatrix(m: readonly number[]): HeadPose {
  if (m.length < 16) {
    return { yaw: 0, pitch: 0, roll: 0 };
  }

  const r10 = m[1] ?? 0;
  const r11 = m[5] ?? 1;
  const r02 = m[8] ?? 0;
  const r12 = m[9] ?? 0;
  const r22 = m[10] ?? 1;

  const pitchRad = Math.asin(clamp(-r12, -1, 1));
  const yawRad = Math.atan2(r02, r22);
  const rollRad = Math.atan2(r10, r11);

  return {
    yaw: yawRad * RAD_TO_DEG,
    pitch: pitchRad * RAD_TO_DEG,
    roll: rollRad * RAD_TO_DEG,
  };
}

/**
 * Landmark-based yaw fallback for extreme head turns when transformation matrix is unreliable.
 * Uses nose tip (1) relative to left (234) and right (454) face contour landmarks.
 */
export function estimateYawFromContourLandmarks(landmarks: readonly Point2D[]): number | null {
  const nose = landmarks[NOSE_TIP_INDEX];
  const left = landmarks[LEFT_FACE_CONTOUR_INDEX];
  const right = landmarks[RIGHT_FACE_CONTOUR_INDEX];
  if (!nose || !left || !right) return null;

  const midX = (left.x + right.x) / 2;
  const halfWidth = Math.max(0.02, Math.abs(right.x - left.x) / 2);
  const ratio = clamp((nose.x - midX) / halfWidth, -1.5, 1.5);
  return ratio * 45;
}

export function getReliableHeadPose(
  matrix: readonly number[] | undefined | null,
  landmarks: readonly Point2D[] | undefined | null,
): HeadPose {
  const landmarkYaw = landmarks ? estimateYawFromContourLandmarks(landmarks) : null;

  if (!matrix || matrix.length < 16 || matrix.some((v) => !Number.isFinite(v))) {
    return { yaw: landmarkYaw ?? 0, pitch: 0, roll: 0 };
  }

  const matPose = decomposeTransformationMatrix(matrix);
  // At large angles (|yaw| > 35°) or if matrix yaw collapses near 0 while contour shows large turn,
  // prefer the landmark contour estimate.
  if (landmarkYaw !== null && (Math.abs(landmarkYaw) > 30 && Math.abs(matPose.yaw) < 15)) {
    return { ...matPose, yaw: landmarkYaw };
  }
  return matPose;
}

export function applyNeutralPose(raw: HeadPose, neutral: HeadPose): HeadPose {
  return {
    yaw: raw.yaw - neutral.yaw,
    pitch: raw.pitch - neutral.pitch,
    roll: raw.roll - neutral.roll,
  };
}
