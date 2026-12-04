export interface Point2D {
  x: number;
  y: number;
  z?: number;
}

// MediaPipe FaceLandmarker 478-point indices for EAR
export const LEFT_EYE_EAR_INDICES = [33, 160, 158, 133, 153, 144] as const;
export const RIGHT_EYE_EAR_INDICES = [362, 385, 387, 263, 373, 380] as const;

// Clean eye contour loops for minimal cockpit overlay
export const LEFT_EYE_CONTOUR = [
  33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246,
] as const;

export const RIGHT_EYE_CONTOUR = [
  362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398,
] as const;

// Inner lip landmarks for MAR: top=13, bottom=14, left=78, right=308
export const MOUTH_MAR_INDICES = {
  top: 13,
  bottom: 14,
  left: 78,
  right: 308,
} as const;

// Clean inner mouth contour for overlay
export const MOUTH_CONTOUR = [
  78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95,
] as const;

// Nose tip landmark for head-pose direction vector
export const NOSE_TIP_INDEX = 1;
