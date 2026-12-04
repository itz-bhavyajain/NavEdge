import { LEFT_EYE_EAR_INDICES, RIGHT_EYE_EAR_INDICES, type Point2D } from './landmarkIndices';

export interface GlareResult {
  glareDetected: boolean;
  saturatedRatio: number;
}

/**
 * Pure pixel luminance check on a small eye-region RGBA buffer.
 * Returns glareDetected = true if > 18% of pixels are near saturation (luminance > 235).
 */
export function analyzeEyeGlare(rgbaPixels: Uint8ClampedArray): GlareResult {
  const totalPixels = Math.floor(rgbaPixels.length / 4);
  if (totalPixels === 0) return { glareDetected: false, saturatedRatio: 0 };

  let saturated = 0;
  for (let i = 0; i < rgbaPixels.length; i += 4) {
    const r = rgbaPixels[i] ?? 0;
    const g = rgbaPixels[i + 1] ?? 0;
    const b = rgbaPixels[i + 2] ?? 0;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    if (lum > 235) {
      saturated += 1;
    }
  }

  const saturatedRatio = saturated / totalPixels;
  return {
    glareDetected: saturatedRatio > 0.18,
    saturatedRatio,
  };
}

let scratchCanvas: HTMLCanvasElement | null = null;

/**
 * Samples a tiny 32x16 eye-region patch from the video in volatile RAM and discards immediately.
 * Never calls toBlob or toDataURL (respects PrivacyGuard).
 */
export function sampleVideoEyeGlare(
  video: HTMLVideoElement,
  landmarks: readonly Point2D[],
): GlareResult {
  if (video.videoWidth === 0 || video.videoHeight === 0 || landmarks.length === 0) {
    return { glareDetected: false, saturatedRatio: 0 };
  }

  const eyePoints = [...LEFT_EYE_EAR_INDICES, ...RIGHT_EYE_EAR_INDICES]
    .map((idx) => landmarks[idx])
    .filter((p): p is Point2D => Boolean(p));

  if (eyePoints.length === 0) return { glareDetected: false, saturatedRatio: 0 };

  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  for (const p of eyePoints) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const sx = Math.max(0, (minX - 0.03) * video.videoWidth);
  const sy = Math.max(0, (minY - 0.03) * video.videoHeight);
  const sw = Math.max(8, Math.min(video.videoWidth - sx, (maxX - minX + 0.06) * video.videoWidth));
  const sh = Math.max(4, Math.min(video.videoHeight - sy, (maxY - minY + 0.06) * video.videoHeight));

  if (!scratchCanvas) {
    scratchCanvas = document.createElement('canvas');
    scratchCanvas.width = 16;
    scratchCanvas.height = 8;
  }
  const ctx = scratchCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { glareDetected: false, saturatedRatio: 0 };

  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, 16, 8);
  const imgData = ctx.getImageData(0, 0, 16, 8);
  return analyzeEyeGlare(imgData.data);
}
