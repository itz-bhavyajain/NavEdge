import {
  DEFAULT_EAR_BASELINE,
  DEFAULT_OPENNESS_RATIO_THRESHOLD,
  YAWN_THRESHOLDS,
} from '../engine/thresholds';

export interface PoseFeatureVector {
  earL: number;
  earR: number;
  earAvg: number;
  blinkL: number;
  blinkR: number;
  mar: number;
  jawOpen: number;
  yaw: number;
  pitch: number;
  handDetected: number; // 0 or 1
  handMouthOverlap: number; // 0 or 1
  handEarOverlap: number; // 0 or 1
  handEyeOverlap: number; // 0 or 1
}

export type NumericFeatureKey = keyof PoseFeatureVector;

export type GlassesProfileKey = 'withGlasses' | 'withoutGlasses';

export type EyesPoseId = 'eyesOpen' | 'eyesSquint' | 'eyesClosed';
export type MouthPoseId = 'mouthNeutral' | 'mouthEarlyYawn' | 'mouthFullYawn' | 'mouthHandYawn';
export type PosturePoseId = 'neutralPose' | 'phoneOnEar' | 'lookingDownPhone';
export type AnyPoseId = EyesPoseId | MouthPoseId | PosturePoseId;

export interface PoseCentroid {
  sampleCount: number;
  medians: PoseFeatureVector;
  iqrs: PoseFeatureVector;
  trainedAt: number;
}

export interface EyesBranchProfile {
  eyesOpen?: PoseCentroid;
  eyesSquint?: PoseCentroid;
  eyesClosed?: PoseCentroid;
  derived: {
    leftEarBaseline?: number;
    rightEarBaseline?: number;
    eyeClosedThreshold?: number; // openness ratio threshold
    eyeSquintThreshold?: number;
    contrastQuality: 'good' | 'low' | 'untrained';
  };
}

export interface MouthBranchProfile {
  mouthNeutral?: PoseCentroid;
  mouthEarlyYawn?: PoseCentroid;
  mouthFullYawn?: PoseCentroid;
  mouthHandYawn?: PoseCentroid;
  derived: {
    marThreshold?: number;
    jawOpenTrigger?: number;
  };
}

export interface PostureBranchProfile {
  neutralPose?: PoseCentroid;
  phoneOnEar?: PoseCentroid;
  lookingDownPhone?: PoseCentroid;
  derived: {
    neutralYaw?: number;
    neutralPitch?: number;
    phoneDownPitch?: number;
  };
}

export interface PersonalPoseProfile {
  version: 1;
  activeGlassesMode: GlassesProfileKey;
  eyes: {
    withGlasses: EyesBranchProfile;
    withoutGlasses: EyesBranchProfile;
  };
  mouth: MouthBranchProfile;
  posture: PostureBranchProfile;
}

export const FEATURE_KEYS: readonly NumericFeatureKey[] = [
  'earL',
  'earR',
  'earAvg',
  'blinkL',
  'blinkR',
  'mar',
  'jawOpen',
  'yaw',
  'pitch',
  'handDetected',
  'handMouthOverlap',
  'handEarOverlap',
  'handEyeOverlap',
] as const;

function medianAndIqr(values: number[]): { median: number; iqr: number } {
  if (values.length === 0) return { median: 0, iqr: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const mid = Math.floor(n / 2);
  const med = n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  const q1 = sorted[Math.floor(n * 0.25)]!;
  const q3 = sorted[Math.floor(n * 0.75)]!;
  return { median: med, iqr: Math.max(0, q3 - q1) };
}

export function createEmptyPoseProfile(): PersonalPoseProfile {
  return {
    version: 1,
    activeGlassesMode: 'withGlasses',
    eyes: {
      withGlasses: { derived: { contrastQuality: 'untrained' } },
      withoutGlasses: { derived: { contrastQuality: 'untrained' } },
    },
    mouth: { derived: {} },
    posture: { derived: {} },
  };
}

/**
 * Computes median + spread (IQR) per feature from captured numerical feature vectors.
 */
export function computeFeatureCentroid(
  samples: readonly PoseFeatureVector[],
  trainedAt = Date.now(),
): PoseCentroid {
  const medians = {} as PoseFeatureVector;
  const iqrs = {} as PoseFeatureVector;

  for (const key of FEATURE_KEYS) {
    const vals = samples.map((s) => s[key]);
    const { median, iqr } = medianAndIqr(vals);
    medians[key] = Number(median.toFixed(4));
    iqrs[key] = Number(iqr.toFixed(4));
  }

  return {
    sampleCount: samples.length,
    medians,
    iqrs,
    trainedAt,
  };
}

export function deriveEyesThresholds(branch: EyesBranchProfile): EyesBranchProfile['derived'] {
  const open = branch.eyesOpen;
  const squint = branch.eyesSquint;
  const closed = branch.eyesClosed;

  if (!open && !closed) {
    return { contrastQuality: 'untrained' };
  }

  const leftBase = open ? Math.max(0.12, open.medians.earL) : DEFAULT_EAR_BASELINE;
  const rightBase = open ? Math.max(0.12, open.medians.earR) : DEFAULT_EAR_BASELINE;
  const openAvg = open ? Math.max(0.12, open.medians.earAvg) : DEFAULT_EAR_BASELINE;

  if (!open || !closed) {
    return {
      leftEarBaseline: Number(leftBase.toFixed(3)),
      rightEarBaseline: Number(rightBase.toFixed(3)),
      contrastQuality: 'untrained',
    };
  }

  const closedRatio = closed.medians.earAvg / openAvg;
  const squintRatio = squint ? squint.medians.earAvg / openAvg : (1 + closedRatio) / 2;
  const separation = open.medians.earAvg - closed.medians.earAvg;
  const contrastQuality: 'good' | 'low' = separation >= 0.04 ? 'good' : 'low';

  // Place closed threshold ~42% from closed toward squint/open
  const upperRef = Math.min(1.0, Math.max(closedRatio + 0.05, squintRatio));
  const closedThresh = Math.max(
    0.42,
    Math.min(0.78, closedRatio + 0.42 * (upperRef - closedRatio)),
  );
  const squintThresh = Math.max(closedThresh + 0.04, Math.min(0.92, squintRatio));

  return {
    leftEarBaseline: Number(leftBase.toFixed(3)),
    rightEarBaseline: Number(rightBase.toFixed(3)),
    eyeClosedThreshold: Number(closedThresh.toFixed(2)),
    eyeSquintThreshold: Number(squintThresh.toFixed(2)),
    contrastQuality,
  };
}

export function deriveMouthThresholds(mouth: MouthBranchProfile): MouthBranchProfile['derived'] {
  const neutral = mouth.mouthNeutral;
  const full = mouth.mouthFullYawn;
  const early = mouth.mouthEarlyYawn;

  if (!neutral && !full && !early) return {};

  const neutralMar = neutral?.medians.mar ?? 0.14;
  const yawnMar = early?.medians.mar ?? full?.medians.mar ?? 0.58;
  const marThreshold =
    yawnMar > neutralMar + 0.08
      ? Number(Math.max(0.32, Math.min(0.75, neutralMar + 0.5 * (yawnMar - neutralMar))).toFixed(2))
      : undefined;

  const neutralJaw = neutral?.medians.jawOpen ?? 0.05;
  const yawnJaw = early?.medians.jawOpen ?? full?.medians.jawOpen ?? 0.55;
  const jawOpenTrigger =
    yawnJaw > neutralJaw + 0.1
      ? Number(Math.max(0.25, Math.min(0.65, neutralJaw + 0.45 * (yawnJaw - neutralJaw))).toFixed(2))
      : undefined;

  return { marThreshold, jawOpenTrigger };
}

export function derivePostureThresholds(
  posture: PostureBranchProfile,
): PostureBranchProfile['derived'] {
  return {
    neutralYaw: posture.neutralPose ? Number(posture.neutralPose.medians.yaw.toFixed(1)) : undefined,
    neutralPitch: posture.neutralPose
      ? Number(posture.neutralPose.medians.pitch.toFixed(1))
      : undefined,
    phoneDownPitch: posture.lookingDownPhone
      ? Number(posture.lookingDownPhone.medians.pitch.toFixed(1))
      : undefined,
  };
}

export interface AppliedPoseThresholds {
  leftEarBaseline: number;
  rightEarBaseline: number;
  opennessRatioThreshold: number;
  marThreshold: number;
  jawOpenTrigger: number;
  neutralYaw: number;
  neutralPitch: number;
  phoneDownPitch: number | undefined;
}

/**
 * Applies saved personal centroids to live thresholds in < 0.05 ms (pure arithmetic).
 * Falls back cleanly to defaults when any pose is untrained.
 */
export function applyPersonalPoseProfile(
  profile: PersonalPoseProfile,
  defaults: {
    leftEarBaseline?: number;
    rightEarBaseline?: number;
    opennessRatioThreshold?: number;
    marThreshold?: number;
  } = {},
): AppliedPoseThresholds {
  const eyeBranch = profile.eyes[profile.activeGlassesMode];
  return {
    leftEarBaseline:
      eyeBranch.derived.leftEarBaseline ?? defaults.leftEarBaseline ?? DEFAULT_EAR_BASELINE,
    rightEarBaseline:
      eyeBranch.derived.rightEarBaseline ?? defaults.rightEarBaseline ?? DEFAULT_EAR_BASELINE,
    opennessRatioThreshold:
      eyeBranch.derived.eyeClosedThreshold ??
      defaults.opennessRatioThreshold ??
      DEFAULT_OPENNESS_RATIO_THRESHOLD,
    marThreshold:
      profile.mouth.derived.marThreshold ??
      defaults.marThreshold ??
      YAWN_THRESHOLDS.defaultMarThreshold,
    jawOpenTrigger: profile.mouth.derived.jawOpenTrigger ?? YAWN_THRESHOLDS.jawOpenTrigger,
    neutralYaw: profile.posture.derived.neutralYaw ?? 0,
    neutralPitch: profile.posture.derived.neutralPitch ?? 0,
    phoneDownPitch: profile.posture.derived.phoneDownPitch,
  };
}

/**
 * Pure <0.01 ms check against the user's trained 10-frame "Phone on Ear" centroid.
 */
export function matchesTrainedPhoneOnEar(
  profile: PersonalPoseProfile,
  current: Pick<PoseFeatureVector, 'handDetected' | 'handEarOverlap' | 'yaw' | 'pitch'>,
): boolean {
  const trained = profile.posture.phoneOnEar;
  if (!trained || current.handDetected < 0.5) return false;
  if (current.handEarOverlap >= 0.5) return true;
  if (trained.medians.handEarOverlap < 0.5) return false;
  return (
    Math.abs(current.yaw - trained.medians.yaw) <= 12 &&
    Math.abs(current.pitch - trained.medians.pitch) <= 10
  );
}

/**
 * Pure <0.01 ms check against the user's trained 10-frame "Yawn With Hand Over Mouth" centroid.
 */
export function matchesTrainedHandYawn(
  profile: PersonalPoseProfile,
  current: Pick<PoseFeatureVector, 'earAvg' | 'pitch' | 'handDetected' | 'handMouthOverlap'> & {
    handEarOverlap?: number;
  },
): boolean {
  const trained = profile.mouth.mouthHandYawn;
  if (!trained || current.handDetected < 0.5) return false;
  // Strictly require hand over mouth, and never match when hand is on the ear
  if ((current.handEarOverlap ?? 0) >= 0.5) return false;
  if (current.handMouthOverlap < 0.5) return false;
  const earClose = Math.abs(current.earAvg - trained.medians.earAvg) <= 0.12;
  const pitchClose = Math.abs(current.pitch - trained.medians.pitch) <= 15;
  return earClose && pitchClose;
}
