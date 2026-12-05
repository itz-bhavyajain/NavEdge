import type { LightLevel } from './imageQuality';

export type EnhancementMode = 'auto' | 'off' | 'force';

export interface EnhancementParams {
  active: boolean;
  strength: number; // 0..1 monotonic
  gamma: number; // 1.0 (off) .. 1.9
  brightnessGain: number; // 1.0 .. 1.65
  contrastGain: number; // 1.0 .. 1.4
  denoiseWeight: number; // 0 .. 0.35
}

/**
 * Pure monotonic mapping from measured luminance & lightLevel to enhancement strength.
 * Leaves BRIGHT frames completely untouched (active = false, strength = 0).
 */
export function computeEnhancementParams(
  lightLevel: LightLevel,
  meanLuminance: number,
  contrast: number,
  mode: EnhancementMode = 'auto',
): EnhancementParams {
  if (mode === 'off') {
    return {
      active: false,
      strength: 0,
      gamma: 1,
      brightnessGain: 1,
      contrastGain: 1,
      denoiseWeight: 0,
    };
  }

  if (mode === 'auto' && lightLevel === 'BRIGHT') {
    return {
      active: false,
      strength: 0,
      gamma: 1,
      brightnessGain: 1,
      contrastGain: 1,
      denoiseWeight: 0,
    };
  }

  // Monotonic strength: darker luminance -> higher strength in [0.15, 1.0]
  const clampedLum = Math.max(0, Math.min(120, meanLuminance));
  const lumFactor = Math.max(0, Math.min(1, (105 - clampedLum) / 95));
  const lowContrastBoost = contrast < 40 ? Math.min(0.2, (40 - contrast) / 160) : 0;
  const backlitFloor = lightLevel === 'BACKLIT' ? 0.55 : 0;
  const forcedFloor = mode === 'force' ? 0.45 : 0.15;

  const strength = Number(
    Math.min(1, Math.max(forcedFloor, lumFactor + lowContrastBoost, backlitFloor)).toFixed(3),
  );

  return {
    active: true,
    strength,
    gamma: Number((1 + strength * 0.85).toFixed(3)),
    brightnessGain: Number((1 + strength * 0.65).toFixed(3)),
    contrastGain: Number((1 + strength * 0.35).toFixed(3)),
    denoiseWeight: Number((strength > 0.55 ? (strength - 0.55) * 0.6 : 0).toFixed(3)),
  };
}

/**
 * Prevents flicker when lighting hovers near the DIM/BRIGHT boundary (>= 2 s hysteresis).
 */
export class EnhancementHysteresis {
  private active = false;
  private candidateActive: boolean | null = null;
  private candidateSinceMs = 0;
  private readonly holdMs: number;

  constructor(holdMs = 2000) {
    this.holdMs = holdMs;
  }

  update(wantsActive: boolean, nowMs: number, mode: EnhancementMode): boolean {
    if (mode === 'off') {
      this.active = false;
      this.candidateActive = null;
      return false;
    }
    if (mode === 'force') {
      this.active = true;
      this.candidateActive = null;
      return true;
    }
    if (wantsActive === this.active) {
      this.candidateActive = null;
      return this.active;
    }
    if (this.candidateActive !== wantsActive) {
      this.candidateActive = wantsActive;
      this.candidateSinceMs = nowMs;
      return this.active;
    }
    if (nowMs - this.candidateSinceMs >= this.holdMs) {
      this.active = wantsActive;
      this.candidateActive = null;
    }
    return this.active;
  }

  isActive(): boolean {
    return this.active;
  }

  reset(): void {
    this.active = false;
    this.candidateActive = null;
    this.candidateSinceMs = 0;
  }
}

let enhanceCanvas: HTMLCanvasElement | null = null;

/**
 * Renders an enhanced copy of `source` onto a reduced-resolution in-RAM offscreen canvas
 * using GPU-accelerated Canvas2D filter (gamma-like brightness + contrast stretch).
 * Never exports or persists frames (PrivacyGuard safe).
 */
export function renderEnhancedOffscreenFrame(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  params: EnhancementParams,
  targetMaxWidth = 480,
): HTMLCanvasElement | null {
  if (srcW < 4 || srcH < 4) return null;
  const scale = Math.min(1, targetMaxWidth / srcW);
  const dw = Math.max(64, Math.round(srcW * scale));
  const dh = Math.max(48, Math.round(srcH * scale));

  if (!enhanceCanvas) {
    enhanceCanvas = document.createElement('canvas');
  }
  if (enhanceCanvas.width !== dw) enhanceCanvas.width = dw;
  if (enhanceCanvas.height !== dh) enhanceCanvas.height = dh;

  const ctx = enhanceCanvas.getContext('2d', { alpha: false });
  if (!ctx) return null;

  // GPU-accelerated Canvas2D filter pass
  if (params.active) {
    const blurPx = params.denoiseWeight > 0.12 ? 0.5 : 0;
    const bPct = Math.round(params.brightnessGain * 100);
    const cPct = Math.round(params.contrastGain * 100);
    ctx.filter = blurPx > 0
      ? `brightness(${bPct}%) contrast(${cPct}%) blur(${blurPx}px)`
      : `brightness(${bPct}%) contrast(${cPct}%)`;
  } else {
    ctx.filter = 'none';
  }

  ctx.drawImage(source, 0, 0, srcW, srcH, 0, 0, dw, dh);
  ctx.filter = 'none';
  return enhanceCanvas;
}
