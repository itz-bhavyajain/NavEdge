import type { LightLevel } from './imageQuality';

export type EyewearType = 'NONE' | 'CLEAR_GLASSES' | 'SUNGLASSES';
export type ConditionLightKey = 'BRIGHT' | 'DIM' | 'DARK';
export type ConditionKey = `${ConditionLightKey}__${EyewearType}`;

export interface ConditionCalibrationProfile {
  key: ConditionKey;
  leftEarBaseline: number;
  rightEarBaseline: number;
  opennessRatioThreshold: number;
  marThreshold: number;
  neutralYawDeg: number;
  neutralPitchDeg: number;
  neutralRollDeg: number;
  updatedAt: number;
}

export type ConditionProfileStore = Partial<Record<ConditionKey, ConditionCalibrationProfile>>;

const STORAGE_KEY = 'navedge_condition_profiles_v1';

export function toConditionLightKey(lightLevel: LightLevel): ConditionLightKey {
  if (lightLevel === 'BACKLIT') return 'DARK';
  return lightLevel;
}

export function deriveEyewearType(
  spectaclesCompensation: boolean,
  sunglassesDetected: boolean,
): EyewearType {
  if (sunglassesDetected) return 'SUNGLASSES';
  if (spectaclesCompensation) return 'CLEAR_GLASSES';
  return 'NONE';
}

export function makeConditionKey(lightLevel: LightLevel, eyewear: EyewearType): ConditionKey {
  return `${toConditionLightKey(lightLevel)}__${eyewear}`;
}

export function loadConditionProfiles(): ConditionProfileStore {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as ConditionProfileStore;
  } catch {
    return {};
  }
}

export function saveConditionProfiles(store: ConditionProfileStore): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore quota errors
  }
}

const LIGHT_ORDER: ConditionLightKey[] = ['BRIGHT', 'DIM', 'DARK'];

export interface ProfileSelectionResult {
  profile: ConditionCalibrationProfile | null;
  exactMatch: boolean;
  matchedKey: ConditionKey | null;
  needsCalibrationPrompt: boolean;
}

/**
 * Selects the calibrated profile for `targetKey`, or falls back to the nearest stored
 * condition (preferring same eyewear across nearest light level, then same light level).
 */
export function selectConditionProfile(
  store: ConditionProfileStore,
  targetKey: ConditionKey,
): ProfileSelectionResult {
  const exact = store[targetKey];
  if (exact) {
    return {
      profile: exact,
      exactMatch: true,
      matchedKey: targetKey,
      needsCalibrationPrompt: false,
    };
  }

  const [targetLight, targetEyewear] = targetKey.split('__') as [ConditionLightKey, EyewearType];
  const targetLightIdx = LIGHT_ORDER.indexOf(targetLight);

  const candidates = Object.values(store).filter(
    (p): p is ConditionCalibrationProfile => Boolean(p),
  );
  if (candidates.length === 0) {
    return {
      profile: null,
      exactMatch: false,
      matchedKey: null,
      needsCalibrationPrompt: true,
    };
  }

  candidates.sort((a, b) => {
    const [aL, aE] = a.key.split('__') as [ConditionLightKey, EyewearType];
    const [bL, bE] = b.key.split('__') as [ConditionLightKey, EyewearType];
    const aEyePenalty = aE === targetEyewear ? 0 : 10;
    const bEyePenalty = bE === targetEyewear ? 0 : 10;
    const aLightDist = Math.abs(LIGHT_ORDER.indexOf(aL) - targetLightIdx);
    const bLightDist = Math.abs(LIGHT_ORDER.indexOf(bL) - targetLightIdx);
    return aEyePenalty + aLightDist - (bEyePenalty + bLightDist);
  });

  const best = candidates[0]!;
  return {
    profile: best,
    exactMatch: false,
    matchedKey: best.key,
    needsCalibrationPrompt: true,
  };
}

/**
 * Slow running-median baseline adapter (~60 s window), clamped to +/-15% of the
 * calibrated baseline and frozen whenever drowsiness, yawn, or occlusion is suspected.
 */
export class AdaptiveEarBaseline {
  private calibratedEar: number;
  private currentBaseline: number;
  private samples: Array<{ ts: number; ear: number }> = [];
  private lastSampleTs = -Infinity;
  private readonly windowMs: number;

  constructor(calibratedEar = 0.28, windowMs = 60_000) {
    this.calibratedEar = calibratedEar;
    this.currentBaseline = calibratedEar;
    this.windowMs = windowMs;
  }

  setCalibratedBaseline(calibratedEar: number): void {
    this.calibratedEar = Math.max(0.12, Math.min(0.45, calibratedEar));
    this.currentBaseline = this.calibratedEar;
    this.samples = [];
    this.lastSampleTs = -Infinity;
  }

  update(params: {
    nowMs: number;
    rawEar: number;
    confidentlyOpen: boolean;
    freezeAdaptation: boolean;
  }): number {
    if (params.freezeAdaptation || !params.confidentlyOpen) {
      return this.currentBaseline;
    }
    if (params.rawEar < 0.12 || params.rawEar > 0.5) {
      return this.currentBaseline;
    }
    // Sample at most once every 250 ms to keep 60 s window <= 240 samples
    if (params.nowMs - this.lastSampleTs < 250) {
      return this.currentBaseline;
    }
    this.lastSampleTs = params.nowMs;
    this.samples.push({ ts: params.nowMs, ear: params.rawEar });

    const cutoff = params.nowMs - this.windowMs;
    while (this.samples.length > 0 && this.samples[0]!.ts < cutoff) {
      this.samples.shift();
    }

    if (this.samples.length >= 12) {
      const sorted = this.samples.map((s) => s.ear).sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)]!;
      const minAllowed = this.calibratedEar * 0.85;
      const maxAllowed = this.calibratedEar * 1.15;
      this.currentBaseline = Number(
        Math.min(maxAllowed, Math.max(minAllowed, median)).toFixed(4),
      );
    }

    return this.currentBaseline;
  }

  getBaseline(): number {
    return this.currentBaseline;
  }

  getCalibratedBaseline(): number {
    return this.calibratedEar;
  }
}
