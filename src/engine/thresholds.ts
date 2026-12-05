import type { DistractionSensitivity } from '../types/edge';

/**
 * Single source of truth for Cabin DMS thresholds, hysteresis, and cooldowns (Module 1.3).
 * All timers are time-based (frame-rate independent).
 */

export const DEFAULT_EAR_THRESHOLD = 0.21;
export const DEFAULT_OPENNESS_RATIO_THRESHOLD = 0.68;
export const DEFAULT_EAR_BASELINE = 0.30;
export const DEFAULT_MICROSLEEP_HOLD_SEC = 2.2;
export const EYE_REOPEN_HYSTERESIS_OFFSET = 0.08;
export const EYE_CLOSED_DEBOUNCE_MS = 65;
export const FRAME_GAP_SAFETY_MS = 400; // Only discard gaps > 400 ms; 150-400 ms continues previous state
export const BLINK_BLENDSHAPE_AGREEMENT = 0.35;

export const EYE_CLOSURE_BASE_TIERS_SEC = {
  tier1Chime: 0.8,
  tier2Voice: 1.5,
  tier3Urgent: 3.6,
} as const;

export const DISTRACTION_LIMITS_DEG = {
  sideAbsYaw: 25,
  downPitch: 11,
  eyeLookDownTrigger: 0.42,
  eyeLookDownPitchFloor: 5,
  faceLostDownPitch: 10,
  faceLostEyeLookDown: 0.38,
  phoneInHandPitchFloor: 7,
  phoneInHandEyeLookDown: 0.35,
  extremeLostYaw: 45,
} as const;

export const SIDE_DISTRACTION_TIERS_SEC = {
  tier1Chime: 10.0,
  tier2Voice: 13.0,
  tier3Urgent: 16.0,
} as const;

export const DOWN_DISTRACTION_TIERS_SEC = {
  tier1Chime: 4.0,
  tier2Voice: 6.0,
  tier3Urgent: 8.0,
} as const;

export const DISTRACTION_SENSITIVITY_SCALE: Record<DistractionSensitivity, number> = {
  Relaxed: 1.5,
  Balanced: 1.0,
  Strict: 0.7,
} as const;

export const VEHICLE_CONTEXT_THRESHOLDS = {
  lowSpeedKmh: 25,
  highwaySpeedKmh: 80,
  lowSpeedScale: 1.25,
  highwaySideScale: 0.8,
} as const;

export const EYES_COVERED_THRESHOLDS_SEC = {
  briefRubMin: 1.0,
  briefRubMax: 2.0,
  rubWindowMs: 5 * 60 * 1000,
  rubFatiguedCount: 3,
  tier1Chime: 1.2,
  tier2Voice: 2.5,
  tier3Urgent: 4.0,
} as const;

export const YAWN_THRESHOLDS = {
  minDurationSec: 1.1,
  jawOpenTrigger: 0.45,
  defaultMarThreshold: 0.48,
  talkingWindowMs: 1500,
  talkingMaxTransitions: 3,
  talkingMaxJawReversals: 3,
  talkingJawDeltaMin: 0.06,
  speechScoreThreshold: 0.35,
  speechHoldMs: 2000,
  speechOverrideJawOpen: 0.68,
  speechOverrideMinDurationSec: 1.3,
  speechOverrideMaxWidthSpread: 0.18,
  eyeFreezeAfterYawnSec: 1.0,
  fatiguedCountWindowMs: 10 * 60 * 1000, // 10 minutes
  fatiguedMinCount: 3,
} as const;

export const HAND_THRESHOLDS = {
  mouthBoxPaddingRatio: 0.4,
  eyeBoxPaddingRatio: 0.4,
  earBoxPaddingRatio: 0.65,
  boxOverlapMinRatio: 0.25,
  temporalHoldMs: 450,
  temporalHoldLowFpsMs: 750,
  occlusionDebounceMs: 80,
  distractionDebounceMs: 65,
  probableYawnPrecursorConfirmSec: 0.4,
  probableYawnClueConfirmSec: 0.7,
  probableYawnJawPrecursor: 0.2,
  probableYawnMarPrecursor: 0.35,
  preOcclusionLookbackMs: 1000,
  noFaceGraceSec: 1.5,
  lastFaceBoxMaxAgeMs: 1500,
  phoneCallHoldSec: 3.5,
  phoneCallVoiceSec: 5.5,
  phoneCallUrgentSec: 8.0,
  phoneUseChimeSec: 3.0,
  phoneUseVoiceSec: 5.0,
  phoneUseUrgentSec: 7.5,
  leakyDecayRate: 0.6,
  leakyHardResetSec: 1.0,
  adjustingGlassesMinHandScore: 0.6,
  adjustingGlassesMaxSec: 2.0,
  adjustingGlassesCooldownMs: 5000,
  briefHandNearFaceMaxSec: 1.0,
} as const;

export const COUGH_THRESHOLDS = {
  defaultSensitivity: 0.5,
  windowMs: 2 * 60 * 1000, // 2 minutes
  advisoryMinCount: 3,
  advisoryCooldownMs: 60_000,
} as const;

export const PERCLOS_THRESHOLDS = {
  fatiguedPercent: 15,
  drowsyPercent: 30,
} as const;

export const NO_FACE_THRESHOLDS_SEC = {
  bannerAfter: 2.0,
  chimeAfter: 5.0,
} as const;

export const SUPPRESSION_LIMITS_SEC = {
  naturalBlinkMax: 0.4,
  logRateLimitMs: 5000,
} as const;

export const COOLDOWN_MS = {
  CHIME: 6000,
  VOICE: 10000,
  URGENT: 5000,
} as const;

export const HYSTERESIS_DOWNGRADE_MS = 1000;
export const ESCALATION_RESET_NORMAL_MS = 3000;

export function getScaledDistractionTimings(
  sensitivity: DistractionSensitivity,
  speedKmh = 45,
  parkingMode = false,
) {
  const sensScale = DISTRACTION_SENSITIVITY_SCALE[sensitivity];
  const isLowSpeed = parkingMode || speedKmh < VEHICLE_CONTEXT_THRESHOLDS.lowSpeedKmh;
  const isHighway = !isLowSpeed && speedKmh >= VEHICLE_CONTEXT_THRESHOLDS.highwaySpeedKmh;

  const sideScale =
    sensScale *
    (isLowSpeed
      ? VEHICLE_CONTEXT_THRESHOLDS.lowSpeedScale
      : isHighway
        ? VEHICLE_CONTEXT_THRESHOLDS.highwaySideScale
        : 1.0);

  const downScale =
    sensScale * (isLowSpeed ? VEHICLE_CONTEXT_THRESHOLDS.lowSpeedScale : 1.0);

  return {
    isLowSpeed,
    isHighway,
    side: {
      tier1Chime: Number((SIDE_DISTRACTION_TIERS_SEC.tier1Chime * sideScale).toFixed(2)),
      tier2Voice: Number((SIDE_DISTRACTION_TIERS_SEC.tier2Voice * sideScale).toFixed(2)),
      tier3Urgent: Number((SIDE_DISTRACTION_TIERS_SEC.tier3Urgent * sideScale).toFixed(2)),
    },
    down: {
      tier1Chime: Number((DOWN_DISTRACTION_TIERS_SEC.tier1Chime * downScale).toFixed(2)),
      tier2Voice: Number((DOWN_DISTRACTION_TIERS_SEC.tier2Voice * downScale).toFixed(2)),
      tier3Urgent: Number((DOWN_DISTRACTION_TIERS_SEC.tier3Urgent * downScale).toFixed(2)),
    },
  };
}

export function getScaledEyeClosureTiers(microsleepHoldSec: number) {
  const scale = Math.max(0.4, microsleepHoldSec / DEFAULT_MICROSLEEP_HOLD_SEC);
  return {
    tier1Chime: Number((EYE_CLOSURE_BASE_TIERS_SEC.tier1Chime * scale).toFixed(2)),
    tier2Voice: Number((EYE_CLOSURE_BASE_TIERS_SEC.tier2Voice * scale).toFixed(2)),
    tier3Urgent: Number((EYE_CLOSURE_BASE_TIERS_SEC.tier3Urgent * scale).toFixed(2)),
  };
}
