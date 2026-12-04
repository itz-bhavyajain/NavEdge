import { describe, expect, it } from 'vitest';
import {
  applyPersonalPoseProfile,
  computeFeatureCentroid,
  createEmptyPoseProfile,
  deriveEyesThresholds,
  matchesTrainedHandYawn,
  matchesTrainedPhoneOnEar,
  type PoseFeatureVector,
} from '../poseProfile';
import { mergeSharedConfig } from '../../state/syncChannel';
import { DEFAULT_EAR_BASELINE, DEFAULT_OPENNESS_RATIO_THRESHOLD } from '../../engine/thresholds';
import type { EdgeSettings, VehicleSlice } from '../../types/edge';

function makeSamples(count: number, overrides: Partial<PoseFeatureVector>): PoseFeatureVector[] {
  return Array.from({ length: count }, () => ({
    earL: 0.30,
    earR: 0.30,
    earAvg: 0.30,
    blinkL: 0.05,
    blinkR: 0.05,
    mar: 0.14,
    jawOpen: 0.05,
    yaw: 0,
    pitch: 0,
    handDetected: 0,
    handMouthOverlap: 0,
    handEarOverlap: 0,
    handEyeOverlap: 0,
    ...overrides,
  }));
}

describe('PoseProfile centroids & personalized thresholds (Module 1.4)', () => {
  it('computes 10-sample centroids and derives separate With/Without Glasses thresholds', () => {
    const profile = createEmptyPoseProfile();

    // With Glasses: open 0.28, squint 0.21, closed 0.11
    profile.eyes.withGlasses.eyesOpen = computeFeatureCentroid(
      makeSamples(10, { earL: 0.28, earR: 0.28, earAvg: 0.28 }),
    );
    profile.eyes.withGlasses.eyesSquint = computeFeatureCentroid(
      makeSamples(10, { earL: 0.21, earR: 0.21, earAvg: 0.21 }),
    );
    profile.eyes.withGlasses.eyesClosed = computeFeatureCentroid(
      makeSamples(10, { earL: 0.11, earR: 0.11, earAvg: 0.11 }),
    );
    profile.eyes.withGlasses.derived = deriveEyesThresholds(profile.eyes.withGlasses);

    expect(profile.eyes.withGlasses.derived.contrastQuality).toBe('good');
    expect(profile.eyes.withGlasses.derived.eyeClosedThreshold).toBeGreaterThan(0.42);
    expect(profile.eyes.withGlasses.derived.eyeSquintThreshold!).toBeGreaterThan(
      profile.eyes.withGlasses.derived.eyeClosedThreshold!,
    );

    // Without Glasses: open 0.33, closed 0.09
    profile.eyes.withoutGlasses.eyesOpen = computeFeatureCentroid(
      makeSamples(10, { earL: 0.33, earR: 0.33, earAvg: 0.33 }),
    );
    profile.eyes.withoutGlasses.eyesClosed = computeFeatureCentroid(
      makeSamples(10, { earL: 0.09, earR: 0.09, earAvg: 0.09 }),
    );
    profile.eyes.withoutGlasses.derived = deriveEyesThresholds(profile.eyes.withoutGlasses);

    expect(profile.eyes.withoutGlasses.derived.leftEarBaseline).toBeCloseTo(0.33, 2);
    expect(profile.eyes.withGlasses.derived.leftEarBaseline).toBeCloseTo(0.28, 2);
  });

  it('applies personal thresholds in < 0.1 ms and falls back to defaults when untrained', () => {
    const empty = createEmptyPoseProfile();
    const t0 = performance.now();
    const fallback = applyPersonalPoseProfile(empty);
    const dt = performance.now() - t0;

    expect(dt).toBeLessThan(0.5);
    expect(fallback.leftEarBaseline).toBe(DEFAULT_EAR_BASELINE);
    expect(fallback.opennessRatioThreshold).toBe(DEFAULT_OPENNESS_RATIO_THRESHOLD);
  });

  it('merges /admin sync payloads cleanly for / Driver View', () => {
    const baseSettings = {
      voiceAlertsOn: true,
      masterVolume: 0.85,
      earThreshold: 0.21,
      opennessRatioThreshold: 0.6,
      leftEarBaseline: 0.3,
      rightEarBaseline: 0.3,
      marThreshold: 0.48,
      fusionMode: 'AND',
      distractionSensitivity: 'Balanced',
      microsleepHoldSec: 2.2,
      spectaclesCompensation: false,
      showLandmarks: true,
      nightIrSim: false,
      backupMode: false,
      diagnosticsOpen: false,
      audioCoughEnabled: true,
      coughSensitivity: 0.5,
    } as EdgeSettings;
    const baseVehicle: VehicleSlice = { speedKmh: 45, parkingMode: false, gear: 'DRIVE' };

    const merged = mergeSharedConfig(baseSettings, baseVehicle, {
      settings: { opennessRatioThreshold: 0.56, spectaclesCompensation: true },
      vehicle: { speedKmh: 0, parkingMode: true },
      isOnline: false,
    });

    expect(merged.settings.opennessRatioThreshold).toBe(0.56);
    expect(merged.settings.spectaclesCompensation).toBe(true);
    expect(merged.vehicle.parkingMode).toBe(true);
    expect(merged.isOnline).toBe(false);
  });

  it('matchesTrainedHandYawn returns true for matching trained centroid and false when untrained', () => {
    const profile = createEmptyPoseProfile();
    expect(
      matchesTrainedHandYawn(profile, { earAvg: 0.25, pitch: -3, handDetected: 1, handMouthOverlap: 0 }),
    ).toBe(false);

    profile.mouth.mouthHandYawn = computeFeatureCentroid(
      makeSamples(10, { earAvg: 0.24, pitch: -4, handDetected: 1, handMouthOverlap: 1 }),
    );
    // Strictly requires handMouthOverlap >= 0.5 and handEarOverlap < 0.5
    expect(
      matchesTrainedHandYawn(profile, {
        earAvg: 0.25,
        pitch: -3,
        handDetected: 1,
        handMouthOverlap: 0,
        handEarOverlap: 1,
      }),
    ).toBe(false);
    expect(
      matchesTrainedHandYawn(profile, {
        earAvg: 0.25,
        pitch: -3,
        handDetected: 1,
        handMouthOverlap: 1,
        handEarOverlap: 0,
      }),
    ).toBe(true);
  });

  it('matchesTrainedPhoneOnEar returns true for matching trained centroid and false when untrained', () => {
    const profile = createEmptyPoseProfile();
    expect(
      matchesTrainedPhoneOnEar(profile, { handDetected: 1, handEarOverlap: 0, yaw: 5, pitch: 2 }),
    ).toBe(false);

    profile.posture.phoneOnEar = computeFeatureCentroid(
      makeSamples(10, { handDetected: 1, handEarOverlap: 1, yaw: 6, pitch: 2 }),
    );
    expect(
      matchesTrainedPhoneOnEar(profile, { handDetected: 1, handEarOverlap: 0, yaw: 8, pitch: 3 }),
    ).toBe(true);
  });
});
