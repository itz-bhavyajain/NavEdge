export type LightingStressMode =
  | 'NORMAL'
  | 'DUSK'
  | 'DARK'
  | 'VERY_DARK'
  | 'BACKLIT'
  | 'FLICKER'
  | 'LENS_GLARE';

export interface LightingStressConfig {
  mode: LightingStressMode;
  eyewearGlareOverlay: boolean;
  seed?: number;
}

export const LIGHTING_STRESS_LABELS: Record<LightingStressMode, string> = {
  NORMAL: 'Normal',
  DUSK: 'Dusk (~40% + mild noise)',
  DARK: 'Dark (~15% + strong noise)',
  VERY_DARK: 'Very dark (~6%)',
  BACKLIT: 'Backlit (bright bg, dark face)',
  FLICKER: 'Streetlight flicker',
  LENS_GLARE: 'Lens glare',
};

/**
 * Deterministic 32-bit PRNG (Mulberry32) for reproducible software noise.
 */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pure pixel-level software degradation for reproducible unit tests and offscreen canvas stress-testing.
 */
export function degradeRgbaBuffer(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  config: LightingStressConfig,
  nowMs = 0,
): void {
  const { mode, eyewearGlareOverlay, seed = 1337 } = config;
  if (mode === 'NORMAL' && !eyewearGlareOverlay) return;

  const rng = createSeededRng(seed);
  let brightnessScale = 1.0;
  let contrastScale = 1.0;
  let noiseAmp = 0;

  if (mode === 'DUSK') {
    brightnessScale = 0.4;
    contrastScale = 0.88;
    noiseAmp = 10;
  } else if (mode === 'DARK') {
    brightnessScale = 0.15;
    contrastScale = 0.65;
    noiseAmp = 22;
  } else if (mode === 'VERY_DARK') {
    brightnessScale = 0.06;
    contrastScale = 0.45;
    noiseAmp = 18;
  } else if (mode === 'FLICKER') {
    const pulse = 0.5 + 0.5 * Math.sin(nowMs / 240);
    brightnessScale = 0.14 + pulse * 0.48;
    contrastScale = 0.72 + pulse * 0.2;
    noiseAmp = 14;
  } else if (mode === 'BACKLIT') {
    brightnessScale = 0.28;
    contrastScale = 0.75;
    noiseAmp = 8;
  }

  const totalPixels = Math.min(Math.floor(rgba.length / 4), width * height);
  for (let i = 0; i < totalPixels; i++) {
    const off = i * 4;
    const xNorm = (i % width) / Math.max(1, width);
    const yNorm = Math.floor(i / width) / Math.max(1, height);

    let localBright = brightnessScale;
    let bgLift = 0;

    if (mode === 'BACKLIT') {
      const dx = xNorm - 0.5;
      const dy = yNorm - 0.5;
      const distCenter = Math.sqrt(dx * dx + dy * dy);
      if (distCenter > 0.28) {
        localBright = 1.25;
        bgLift = 115 * Math.min(1, (distCenter - 0.28) / 0.28);
      } else {
        localBright = 0.24;
      }
    }

    const noise = noiseAmp > 0 ? (rng() - 0.5) * 2 * noiseAmp : 0;

    let glareBoost = 0;
    if (mode === 'LENS_GLARE' || eyewearGlareOverlay) {
      // Soft bright reflection blobs over typical upper-center eye zones
      const dLeft = Math.hypot(xNorm - 0.42, yNorm - 0.38);
      const dRight = Math.hypot(xNorm - 0.58, yNorm - 0.38);
      if (dLeft < 0.08) glareBoost += (1 - dLeft / 0.08) * 195;
      if (dRight < 0.08) glareBoost += (1 - dRight / 0.08) * 195;
    }

    for (let c = 0; c < 3; c++) {
      const v = rgba[off + c] ?? 0;
      const centered = (v - 128) * contrastScale + 128;
      const out = centered * localBright + bgLift + glareBoost + noise;
      rgba[off + c] = out < 0 ? 0 : out > 255 ? 255 : Math.round(out);
    }
  }
}

let stressCanvas: HTMLCanvasElement | null = null;

/**
 * Applies software lighting degradation to `source` on a reduced-resolution in-RAM offscreen canvas
 * (320x240) so FPS stays >= 20 and frames are never exported or saved.
 */
export function renderStressDegradedFrame(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  config: LightingStressConfig,
  nowMs: number,
): HTMLCanvasElement | null {
  if (config.mode === 'NORMAL' && !config.eyewearGlareOverlay) return null;
  if (srcW < 4 || srcH < 4) return null;

  const dw = 320;
  const dh = Math.max(180, Math.round((dw * srcH) / srcW));
  if (!stressCanvas) {
    stressCanvas = document.createElement('canvas');
  }
  if (stressCanvas.width !== dw) stressCanvas.width = dw;
  if (stressCanvas.height !== dh) stressCanvas.height = dh;

  const ctx = stressCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, srcW, srcH, 0, 0, dw, dh);
  const img = ctx.getImageData(0, 0, dw, dh);
  degradeRgbaBuffer(img.data, dw, dh, config, nowMs);
  ctx.putImageData(img, 0, 0);
  return stressCanvas;
}
