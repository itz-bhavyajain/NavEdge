import { LEFT_EYE_EAR_INDICES, RIGHT_EYE_EAR_INDICES, type Point2D } from './landmarkIndices';

export interface GlareResult {
  glareDetected: boolean;
  saturatedRatio: number;
  darkEyesDetected: boolean;
  meanLuminance: number;
}

/**
 * Pure pixel luminance check on a small eye-region RGBA buffer.
 * - glareDetected: > 18% of pixels near saturation (luminance > 235)
 * - darkEyesDetected: true ONLY when eye region is very dark (< 24) OR
 *   significantly darker than cheek skin (eyeLum < 55 && eyeLum / cheekLum < 0.55),
 *   preventing false positives in dim indoor lighting with transparent glasses.
 */
export function analyzeEyeGlare(
  rgbaPixels: Uint8ClampedArray,
  cheekLuminance?: number,
): GlareResult {
  const totalPixels = Math.floor(rgbaPixels.length / 4);
  if (totalPixels === 0) {
    return { glareDetected: false, saturatedRatio: 0, darkEyesDetected: false, meanLuminance: 128 };
  }

  let saturated = 0;
  let sumLum = 0;
  for (let i = 0; i < rgbaPixels.length; i += 4) {
    const r = rgbaPixels[i] ?? 0;
    const g = rgbaPixels[i + 1] ?? 0;
    const b = rgbaPixels[i + 2] ?? 0;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    sumLum += lum;
    if (lum > 235) {
      saturated += 1;
    }
  }

  const saturatedRatio = saturated / totalPixels;
  const meanLuminance = sumLum / totalPixels;
  const darkEyesDetected =
    cheekLuminance !== undefined && cheekLuminance > 35
      ? meanLuminance < 55 && meanLuminance / cheekLuminance < 0.55
      : meanLuminance < 24;

  return {
    glareDetected: saturatedRatio > 0.18,
    saturatedRatio,
    darkEyesDetected,
    meanLuminance,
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
    return { glareDetected: false, saturatedRatio: 0, darkEyesDetected: false, meanLuminance: 128 };
  }

  const eyePoints = [...LEFT_EYE_EAR_INDICES, ...RIGHT_EYE_EAR_INDICES]
    .map((idx) => landmarks[idx])
    .filter((p): p is Point2D => Boolean(p));

  if (eyePoints.length === 0) {
    return { glareDetected: false, saturatedRatio: 0, darkEyesDetected: false, meanLuminance: 128 };
  }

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
  if (!ctx) {
    return { glareDetected: false, saturatedRatio: 0, darkEyesDetected: false, meanLuminance: 128 };
  }

  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, 16, 8);
  const imgData = ctx.getImageData(0, 0, 16, 8);

  // Sample a small patch below the eyes (cheek/nose bridge) to compare against eye-lens darkness
  const nose = landmarks[1];
  let cheekLum: number | undefined;
  if (nose) {
    const cx = Math.max(0, Math.min(video.videoWidth - 8, nose.x * video.videoWidth - 4));
    const cy = Math.max(0, Math.min(video.videoHeight - 4, nose.y * video.videoHeight));
    ctx.drawImage(video, cx, cy, 8, 4, 0, 0, 8, 4);
    const cheekData = ctx.getImageData(0, 0, 8, 4).data;
    let sum = 0;
    const count = Math.floor(cheekData.length / 4);
    for (let i = 0; i < cheekData.length; i += 4) {
      sum += 0.299 * (cheekData[i] ?? 0) + 0.587 * (cheekData[i + 1] ?? 0) + 0.114 * (cheekData[i + 2] ?? 0);
    }
    if (count > 0) cheekLum = sum / count;
  }

  return analyzeEyeGlare(imgData.data, cheekLum);
}
