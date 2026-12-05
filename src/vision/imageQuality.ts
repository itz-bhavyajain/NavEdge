import { LEFT_EYE_EAR_INDICES, RIGHT_EYE_EAR_INDICES, type Point2D } from './landmarkIndices';

export type LightLevel = 'BRIGHT' | 'DIM' | 'DARK' | 'BACKLIT';
export type VisionQualityLabel = 'Good' | 'Fair' | 'Poor';

export interface PatchQualityStats {
  meanLuminance: number; // 0..255
  contrast: number; // P90 - P10 luminance spread (0..255)
  clippedDarkPct: number; // 0..100 (% pixels < 15)
  clippedBrightPct: number; // 0..100 (% pixels > 240)
  noiseEstimate: number; // mean abs horizontal luminance diff (0..255)
}

export interface VisionQualityReport {
  lightLevel: LightLevel;
  qualityScore: number; // 0..1
  qualityLabel: VisionQualityLabel;
  reason: string;
  frameStats: PatchQualityStats;
  faceStats: PatchQualityStats | null;
  eyeRegionQuality: number; // 0..1
  mouthRegionQuality: number; // 0..1
  landmarkStability: number; // 0..1
  faceTrackingConfidence: number; // 0..1
  glareOnLenses: boolean;
}

const DEFAULT_PATCH_STATS: PatchQualityStats = {
  meanLuminance: 128,
  contrast: 90,
  clippedDarkPct: 0,
  clippedBrightPct: 0,
  noiseEstimate: 3,
};

export function createDefaultVisionQuality(): VisionQualityReport {
  return {
    lightLevel: 'BRIGHT',
    qualityScore: 0.9,
    qualityLabel: 'Good',
    reason: 'Good lighting',
    frameStats: { ...DEFAULT_PATCH_STATS },
    faceStats: null,
    eyeRegionQuality: 0.9,
    mouthRegionQuality: 0.9,
    landmarkStability: 1,
    faceTrackingConfidence: 1,
    glareOnLenses: false,
  };
}

/**
 * Computes luminance, percentile contrast (P90-P10), dark/bright clipping, and
 * high-frequency noise estimate from a downscaled RGBA buffer in volatile RAM.
 */
export function computePatchStats(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): PatchQualityStats {
  const totalPixels = Math.min(Math.floor(rgba.length / 4), Math.max(0, width * height));
  if (totalPixels <= 0 || width <= 0 || height <= 0) {
    return { ...DEFAULT_PATCH_STATS };
  }

  const hist = new Uint32Array(256);
  let sumLum = 0;
  let darkCount = 0;
  let brightCount = 0;
  let diffSum = 0;
  let diffCount = 0;
  let prevLum = 0;

  for (let i = 0; i < totalPixels; i++) {
    const off = i * 4;
    const r = rgba[off] ?? 0;
    const g = rgba[off + 1] ?? 0;
    const b = rgba[off + 2] ?? 0;
    const lum = Math.min(255, Math.max(0, Math.round(0.299 * r + 0.587 * g + 0.114 * b)));
    hist[lum] = (hist[lum] ?? 0) + 1;
    sumLum += lum;
    if (lum < 15) darkCount += 1;
    if (lum > 240) brightCount += 1;

    const col = i % width;
    if (col > 0) {
      diffSum += Math.abs(lum - prevLum);
      diffCount += 1;
    }
    prevLum = lum;
  }

  const p10Target = Math.floor(totalPixels * 0.1);
  const p90Target = Math.floor(totalPixels * 0.9);
  let cum = 0;
  let p10 = 0;
  let p90 = 255;
  let foundP10 = false;
  for (let v = 0; v < 256; v++) {
    cum += hist[v] ?? 0;
    if (!foundP10 && cum >= p10Target) {
      p10 = v;
      foundP10 = true;
    }
    if (cum >= p90Target) {
      p90 = v;
      break;
    }
  }

  return {
    meanLuminance: sumLum / totalPixels,
    contrast: Math.max(0, p90 - p10),
    clippedDarkPct: (darkCount / totalPixels) * 100,
    clippedBrightPct: (brightCount / totalPixels) * 100,
    noiseEstimate: diffCount > 0 ? diffSum / diffCount : 0,
  };
}

export function classifyLightLevel(
  frameStats: PatchQualityStats,
  faceStats?: PatchQualityStats | null,
): LightLevel {
  if (
    faceStats &&
    (frameStats.meanLuminance >= 100 || frameStats.clippedBrightPct >= 10) &&
    faceStats.meanLuminance < 68 &&
    frameStats.meanLuminance - faceStats.meanLuminance >= 32
  ) {
    return 'BACKLIT';
  }
  const effectiveLum = faceStats ? faceStats.meanLuminance : frameStats.meanLuminance;
  if (effectiveLum < 42) return 'DARK';
  if (effectiveLum < 92) return 'DIM';
  return 'BRIGHT';
}

function scoreRegionQuality(stats: PatchQualityStats | null, fallbackScore: number): number {
  if (!stats) return fallbackScore;
  const lumScore = Math.min(1, Math.max(0, (stats.meanLuminance - 14) / 76));
  const contrastScore = Math.min(1, Math.max(0, (stats.contrast - 14) / 56));
  const glarePenalty = Math.min(0.65, Math.max(0, (stats.clippedBrightPct - 8) / 35));
  const darkPenalty = Math.min(0.4, Math.max(0, (stats.clippedDarkPct - 35) / 60));
  const raw = 0.55 * lumScore + 0.45 * contrastScore - glarePenalty - darkPenalty;
  return Math.min(1, Math.max(0, Number(raw.toFixed(3))));
}

export interface EvaluateQualityInput {
  frameStats: PatchQualityStats;
  faceStats?: PatchQualityStats | null;
  eyeStats?: PatchQualityStats | null;
  mouthStats?: PatchQualityStats | null;
  landmarkStability?: number;
  faceTrackingConfidence?: number;
  glareOnLenses?: boolean;
}

export function evaluateImageQuality(input: EvaluateQualityInput): VisionQualityReport {
  const {
    frameStats,
    faceStats = null,
    eyeStats = null,
    mouthStats = null,
    landmarkStability = 1,
    faceTrackingConfidence = 1,
    glareOnLenses = false,
  } = input;

  const lightLevel = classifyLightLevel(frameStats, faceStats);
  const primary = faceStats ?? frameStats;

  const lumNorm = Math.min(1, Math.max(0, (primary.meanLuminance - 14) / 78));
  const contrastNorm = Math.min(1, Math.max(0, (primary.contrast - 16) / 60));
  const noisePenalty = Math.min(0.35, Math.max(0, (primary.noiseEstimate - 11) / 30));
  const glarePenalty = glareOnLenses ? 0.25 : Math.min(0.25, Math.max(0, (primary.clippedBrightPct - 15) / 40));
  const backlitPenalty = lightLevel === 'BACKLIT' ? 0.22 : 0;

  let qualityScore =
    0.48 * lumNorm +
    0.34 * contrastNorm +
    0.18 * Math.min(1, Math.max(0, landmarkStability)) -
    noisePenalty -
    glarePenalty -
    backlitPenalty;

  qualityScore = Math.min(1, Math.max(0, Number(qualityScore.toFixed(3))));

  const eyeRegionQuality = glareOnLenses
    ? Math.min(scoreRegionQuality(eyeStats, qualityScore), 0.34)
    : scoreRegionQuality(eyeStats, qualityScore);
  const mouthRegionQuality = scoreRegionQuality(mouthStats, qualityScore);

  const qualityLabel: VisionQualityLabel =
    qualityScore >= 0.62 ? 'Good' : qualityScore >= 0.35 ? 'Fair' : 'Poor';

  let reason = 'Good lighting';
  if (glareOnLenses || (eyeStats && eyeStats.clippedBrightPct > 18)) {
    reason = 'Glare on lenses';
  } else if (lightLevel === 'BACKLIT') {
    reason = 'Backlit face';
  } else if (lightLevel === 'DARK') {
    reason = primary.meanLuminance < 22 ? 'Very dark cabin' : 'Dark cabin';
  } else if (primary.contrast < 26) {
    reason = 'Low contrast';
  } else if (primary.noiseEstimate > 18) {
    reason = 'High sensor noise';
  } else if (lightLevel === 'DIM') {
    reason = 'Dim cabin';
  }

  return {
    lightLevel,
    qualityScore,
    qualityLabel,
    reason,
    frameStats,
    faceStats,
    eyeRegionQuality,
    mouthRegionQuality,
    landmarkStability: Math.min(1, Math.max(0, landmarkStability)),
    faceTrackingConfidence: Math.min(1, Math.max(0, faceTrackingConfidence)),
    glareOnLenses: glareOnLenses || Boolean(eyeStats && eyeStats.clippedBrightPct > 18),
  };
}

/**
 * Tracks recent EAR / jawOpen jitter to estimate landmark stability (0..1).
 */
export class LandmarkStabilityTracker {
  private prevEar: number | null = null;
  private prevJaw: number | null = null;
  private jitterEma = 0;

  update(ear: number, jawOpen: number, faceDetected: boolean): number {
    if (!faceDetected) {
      this.prevEar = null;
      this.prevJaw = null;
      return Math.max(0.2, 1 - this.jitterEma * 5);
    }
    if (this.prevEar !== null && this.prevJaw !== null) {
      const dEar = Math.abs(ear - this.prevEar);
      const dJaw = Math.abs(jawOpen - this.prevJaw);
      const instant = Math.min(0.25, dEar * 1.4 + dJaw * 0.6);
      this.jitterEma = this.jitterEma * 0.8 + instant * 0.2;
    }
    this.prevEar = ear;
    this.prevJaw = jawOpen;
    return Number(Math.min(1, Math.max(0, 1 - this.jitterEma * 4.5)).toFixed(3));
  }

  reset(): void {
    this.prevEar = null;
    this.prevJaw = null;
    this.jitterEma = 0;
  }
}

// Reused tiny offscreen canvases in volatile RAM (never exported via toDataURL/toBlob)
let framePatchCanvas: HTMLCanvasElement | null = null;
let regionPatchCanvas: HTMLCanvasElement | null = null;

function getPatchStatsFromSource(
  source: CanvasImageSource,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
  useFrameCanvas: boolean,
): PatchQualityStats | null {
  if (sw < 2 || sh < 2) return null;
  let canvas = useFrameCanvas ? framePatchCanvas : regionPatchCanvas;
  if (!canvas) {
    canvas = document.createElement('canvas');
    if (useFrameCanvas) framePatchCanvas = canvas;
    else regionPatchCanvas = canvas;
  }
  if (canvas.width !== dw) canvas.width = dw;
  if (canvas.height !== dh) canvas.height = dh;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, dw, dh);
  const img = ctx.getImageData(0, 0, dw, dh);
  return computePatchStats(img.data, dw, dh);
}

/**
 * Samples whole-frame (64x48) + face/eye/mouth patches in volatile RAM (~0.2-0.4 ms).
 */
export function sampleFrameAndRegionQuality(
  source: HTMLVideoElement | HTMLCanvasElement,
  landmarks: readonly Point2D[],
  landmarkStability: number,
  faceTrackingConfidence: number,
  glareOnLenses: boolean,
): VisionQualityReport {
  const srcW = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const srcH = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  if (srcW < 4 || srcH < 4) {
    return createDefaultVisionQuality();
  }

  const frameStats =
    getPatchStatsFromSource(source, 0, 0, srcW, srcH, 64, 48, true) ?? { ...DEFAULT_PATCH_STATS };

  let faceStats: PatchQualityStats | null = null;
  let eyeStats: PatchQualityStats | null = null;
  let mouthStats: PatchQualityStats | null = null;

  if (landmarks.length >= 300) {
    let minX = 1;
    let maxX = 0;
    let minY = 1;
    let maxY = 0;
    for (let i = 0; i < landmarks.length; i += 4) {
      const p = landmarks[i];
      if (!p) continue;
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const fx = Math.max(0, minX * srcW);
    const fy = Math.max(0, minY * srcH);
    const fw = Math.min(srcW - fx, Math.max(8, (maxX - minX) * srcW));
    const fh = Math.min(srcH - fy, Math.max(8, (maxY - minY) * srcH));
    faceStats = getPatchStatsFromSource(source, fx, fy, fw, fh, 32, 24, false);

    // Eye region
    const eyePts = [...LEFT_EYE_EAR_INDICES, ...RIGHT_EYE_EAR_INDICES]
      .map((idx) => landmarks[idx])
      .filter((p): p is Point2D => Boolean(p));
    if (eyePts.length > 0) {
      let ex0 = 1;
      let ex1 = 0;
      let ey0 = 1;
      let ey1 = 0;
      for (const p of eyePts) {
        if (p.x < ex0) ex0 = p.x;
        if (p.x > ex1) ex1 = p.x;
        if (p.y < ey0) ey0 = p.y;
        if (p.y > ey1) ey1 = p.y;
      }
      const ex = Math.max(0, (ex0 - 0.03) * srcW);
      const ey = Math.max(0, (ey0 - 0.03) * srcH);
      const ew = Math.min(srcW - ex, Math.max(8, (ex1 - ex0 + 0.06) * srcW));
      const eh = Math.min(srcH - ey, Math.max(4, (ey1 - ey0 + 0.06) * srcH));
      eyeStats = getPatchStatsFromSource(source, ex, ey, ew, eh, 32, 12, false);
    }

    // Mouth region (landmarks 61, 291, 13, 14)
    const mouthPts = [61, 291, 13, 14]
      .map((idx) => landmarks[idx])
      .filter((p): p is Point2D => Boolean(p));
    if (mouthPts.length > 0) {
      let mx0 = 1;
      let mx1 = 0;
      let my0 = 1;
      let my1 = 0;
      for (const p of mouthPts) {
        if (p.x < mx0) mx0 = p.x;
        if (p.x > mx1) mx1 = p.x;
        if (p.y < my0) my0 = p.y;
        if (p.y > my1) my1 = p.y;
      }
      const mx = Math.max(0, (mx0 - 0.03) * srcW);
      const my = Math.max(0, (my0 - 0.03) * srcH);
      const mw = Math.min(srcW - mx, Math.max(8, (mx1 - mx0 + 0.06) * srcW));
      const mh = Math.min(srcH - my, Math.max(4, (my1 - my0 + 0.06) * srcH));
      mouthStats = getPatchStatsFromSource(source, mx, my, mw, mh, 24, 12, false);
    }
  }

  return evaluateImageQuality({
    frameStats,
    faceStats,
    eyeStats,
    mouthStats,
    landmarkStability,
    faceTrackingConfidence,
    glareOnLenses,
  });
}
