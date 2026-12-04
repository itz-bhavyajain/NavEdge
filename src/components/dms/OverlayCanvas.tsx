import {
  LEFT_EYE_CONTOUR,
  MOUTH_CONTOUR,
  NOSE_TIP_INDEX,
  RIGHT_EYE_CONTOUR,
  type Point2D,
} from '../../vision/landmarkIndices';
import { HAND_CONNECTIONS } from '../../vision/handAnalysis';

export interface OverlayDrawInput {
  landmarks: readonly Point2D[];
  hands?: ReadonlyArray<readonly Point2D[]>;
  eyeClosed: boolean;
  isYawning: boolean;
  yawDeg: number;
  pitchDeg: number;
  mirrored: boolean;
  showFramingGuide?: boolean;
  faceOffCenter?: boolean;
}

function drawContour(
  ctx: CanvasRenderingContext2D,
  landmarks: readonly Point2D[],
  indices: readonly number[],
  w: number,
  h: number,
  color: string,
  mirrored: boolean,
): void {
  if (indices.length === 0) return;
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.8;

  indices.forEach((idx, i) => {
    const pt = landmarks[idx];
    if (!pt) return;
    const x = (mirrored ? 1 - pt.x : pt.x) * w;
    const y = pt.y * h;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });

  ctx.closePath();
  ctx.stroke();
}

/**
 * Draws ONLY clean eye contours, mouth contour, head-pose direction vector from nose tip,
 * and a small neutral-pose reticle. Never draws full-face triangles.
 */
export function drawDmsOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: OverlayDrawInput | null,
): void {
  ctx.clearRect(0, 0, width, height);
  if (!data) return;

  // Faint head-box framing guide
  if (data.showFramingGuide) {
    ctx.strokeStyle = data.faceOffCenter
      ? 'rgba(245, 158, 11, 0.55)'
      : 'rgba(6, 182, 212, 0.16)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([6, 6]);
    const gw = width * 0.42;
    const gh = height * 0.62;
    ctx.strokeRect((width - gw) / 2, (height - gh) / 2, gw, gh);
    ctx.setLineDash([]);
  }

  if (data.landmarks.length === 0 && (!data.hands || data.hands.length === 0)) return;

  if (data.landmarks.length > 0) {
    const eyeColor = data.eyeClosed ? '#EF4444' : '#06B6D4';
    const mouthColor = data.isYawning ? '#EF4444' : '#06B6D4';

    drawContour(ctx, data.landmarks, LEFT_EYE_CONTOUR, width, height, eyeColor, data.mirrored);
    drawContour(ctx, data.landmarks, RIGHT_EYE_CONTOUR, width, height, eyeColor, data.mirrored);
    drawContour(ctx, data.landmarks, MOUTH_CONTOUR, width, height, mouthColor, data.mirrored);

    // Nose tip + head-pose direction vector
    const nose = data.landmarks[NOSE_TIP_INDEX];
    if (nose) {
      const nx = (data.mirrored ? 1 - nose.x : nose.x) * width;
      const ny = nose.y * height;

      ctx.strokeStyle = 'rgba(16, 185, 129, 0.75)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(nx, ny, 7, 0, Math.PI * 2);
      ctx.stroke();

      const yawSign = data.mirrored ? -1 : 1;
      const dx = Math.sin((data.yawDeg * Math.PI) / 180) * 70 * yawSign;
      const dy = Math.sin((data.pitchDeg * Math.PI) / 180) * 70;

      ctx.strokeStyle = '#06B6D4';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(nx, ny);
      ctx.lineTo(nx + dx, ny + dy);
      ctx.stroke();

      ctx.fillStyle = '#06B6D4';
      ctx.beginPath();
      ctx.arc(nx + dx, ny + dy, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Lightly draw hand skeleton (cyan, thin) when hands are detected
  if (data.hands && data.hands.length > 0) {
    ctx.strokeStyle = 'rgba(6, 182, 212, 0.72)';
    ctx.fillStyle = 'rgba(6, 182, 212, 0.85)';
    ctx.lineWidth = 1.4;

    for (const hand of data.hands) {
      for (const [aIdx, bIdx] of HAND_CONNECTIONS) {
        const a = hand[aIdx];
        const b = hand[bIdx];
        if (!a || !b) continue;
        ctx.beginPath();
        ctx.moveTo((data.mirrored ? 1 - a.x : a.x) * width, a.y * height);
        ctx.lineTo((data.mirrored ? 1 - b.x : b.x) * width, b.y * height);
        ctx.stroke();
      }
      for (const pt of hand) {
        ctx.beginPath();
        ctx.arc((data.mirrored ? 1 - pt.x : pt.x) * width, pt.y * height, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}
