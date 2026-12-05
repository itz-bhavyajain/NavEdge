import { describe, expect, it } from 'vitest';
import {
  classifyLightLevel,
  computePatchStats,
  evaluateImageQuality,
} from '../imageQuality';
import { computeEnhancementParams, EnhancementHysteresis } from '../lowLightEnhance';
import { DegradationLadder } from '../../engine/degradationLadder';
import {
  AdaptiveEarBaseline,
  selectConditionProfile,
  type ConditionProfileStore,
} from '../conditionProfiles';
import { aggregateMatrixCell, computeMedian } from '../../engine/robustnessMatrix';
import { degradeRgbaBuffer } from '../lightingStress';
import { DmsStateMachine } from '../../engine/stateMachine';

function makeSolidPatch(r: number, g: number, b: number, w = 16, h = 12): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = 255;
  }
  return buf;
}

describe('Dark & Eyeglasses Robustness Suite', () => {
  it('imageQuality: computes luminance, clipping, contrast and classifies BRIGHT/DIM/DARK/BACKLIT', () => {
    const darkBuf = makeSolidPatch(10, 10, 10);
    const darkStats = computePatchStats(darkBuf, 16, 12);
    expect(darkStats.meanLuminance).toBeCloseTo(10, 0);
    expect(darkStats.clippedDarkPct).toBe(100);
    expect(classifyLightLevel(darkStats)).toBe('DARK');

    const brightBuf = makeSolidPatch(245, 245, 245);
    const brightStats = computePatchStats(brightBuf, 16, 12);
    expect(brightStats.clippedBrightPct).toBe(100);
    expect(classifyLightLevel(brightStats)).toBe('BRIGHT');

    // Backlit: bright frame background + dark face
    const faceDark = computePatchStats(makeSolidPatch(35, 35, 35), 16, 12);
    const bgBright = computePatchStats(makeSolidPatch(180, 180, 180), 16, 12);
    expect(classifyLightLevel(bgBright, faceDark)).toBe('BACKLIT');

    const report = evaluateImageQuality({
      frameStats: bgBright,
      faceStats: faceDark,
      landmarkStability: 0.8,
    });
    expect(report.lightLevel).toBe('BACKLIT');
    expect(report.reason).toBe('Backlit face');
  });

  it('lowLightEnhance: strength is monotonic with darkness and leaves BRIGHT untouched', () => {
    const bright = computeEnhancementParams('BRIGHT', 150, 80, 'auto');
    expect(bright.active).toBe(false);
    expect(bright.strength).toBe(0);

    const dim = computeEnhancementParams('DIM', 75, 45, 'auto');
    const dark = computeEnhancementParams('DARK', 25, 25, 'auto');
    expect(dim.active).toBe(true);
    expect(dark.active).toBe(true);
    expect(dark.strength).toBeGreaterThan(dim.strength);
    expect(dark.gamma).toBeGreaterThan(dim.gamma);

    const hyst = new EnhancementHysteresis(2000);
    expect(hyst.update(true, 0, 'auto')).toBe(false);
    expect(hyst.update(true, 1500, 'auto')).toBe(false);
    expect(hyst.update(true, 2100, 'auto')).toBe(true);
  });

  it('degradationLadder: transitions with hysteresis, fires advisory once per 3 min, and blocks URGENT on poor quality', () => {
    const ladder = new DegradationLadder(1200);
    // Needs 1.2s hold to transition to REDUCED_EYES
    const t0 = ladder.update({
      nowMs: 0,
      faceDetected: true,
      faceLostDurationSec: 0,
      qualityLabel: 'Poor',
      eyeRegionQuality: 0.2,
      mouthRegionQuality: 0.8,
      landmarkStability: 0.5,
      glareOnLenses: true,
      eyeCueDisagreement: true,
    });
    expect(t0.level).toBe('FULL');

    const t1 = ladder.update({
      nowMs: 1300,
      faceDetected: true,
      faceLostDurationSec: 0,
      qualityLabel: 'Poor',
      eyeRegionQuality: 0.2,
      mouthRegionQuality: 0.8,
      landmarkStability: 0.5,
      glareOnLenses: true,
      eyeCueDisagreement: true,
    });
    expect(t1.level).toBe('REDUCED_EYES');
    expect(t1.transitioned).toBe(true);
    expect(t1.requireBothEyeCues).toBe(true);
    expect(t1.allowEyeUrgent).toBe(false);
    expect(t1.eyeHoldMultiplier).toBe(1.3);

    // Advisory fires once after 10s of Poor quality, not again within 3 min
    const adv1 = ladder.update({
      nowMs: 10_500,
      faceDetected: true,
      faceLostDurationSec: 0,
      qualityLabel: 'Poor',
      eyeRegionQuality: 0.2,
      mouthRegionQuality: 0.8,
      landmarkStability: 0.5,
      glareOnLenses: true,
      eyeCueDisagreement: true,
    });
    expect(adv1.firePoorQualityAdvisory).toBe(true);

    const adv2 = ladder.update({
      nowMs: 60_000,
      faceDetected: true,
      faceLostDurationSec: 0,
      qualityLabel: 'Poor',
      eyeRegionQuality: 0.2,
      mouthRegionQuality: 0.8,
      landmarkStability: 0.5,
      glareOnLenses: true,
      eyeCueDisagreement: true,
    });
    expect(adv2.firePoorQualityAdvisory).toBe(false);

    // StateMachine with allowEyeUrgent=false + eyeHoldMultiplier=1.3 never emits URGENT for eye closure
    const sm = new DmsStateMachine();
    let sawUrgent = false;
    for (let ms = 0; ms <= 6000; ms += 100) {
      const out = sm.update({
        timestampMs: ms,
        faceDetected: true,
        eyeClosed: true,
        yawDeg: 0,
        pitchDeg: 0,
        perclosPercent: 80,
        yawnTriggered: false,
        yawnRejectedAsTalking: false,
        microsleepHoldSec: 2.2,
        eyeHoldMultiplier: 1.3,
        allowEyeUrgent: false,
      });
      if (out.alertToFire?.level === 'URGENT') sawUrgent = true;
    }
    expect(sawUrgent).toBe(false);
  });

  it('conditionProfiles: exact match, nearest fallback, and +/-15% adaptive baseline clamp + drowsiness freeze', () => {
    const store: ConditionProfileStore = {
      BRIGHT__CLEAR_GLASSES: {
        key: 'BRIGHT__CLEAR_GLASSES',
        leftEarBaseline: 0.3,
        rightEarBaseline: 0.3,
        opennessRatioThreshold: 0.68,
        marThreshold: 0.55,
        neutralYawDeg: 0,
        neutralPitchDeg: 0,
        neutralRollDeg: 0,
        updatedAt: 1,
      },
      DIM__NONE: {
        key: 'DIM__NONE',
        leftEarBaseline: 0.26,
        rightEarBaseline: 0.26,
        opennessRatioThreshold: 0.65,
        marThreshold: 0.55,
        neutralYawDeg: 0,
        neutralPitchDeg: 0,
        neutralRollDeg: 0,
        updatedAt: 1,
      },
    };

    const exact = selectConditionProfile(store, 'BRIGHT__CLEAR_GLASSES');
    expect(exact.exactMatch).toBe(true);
    expect(exact.needsCalibrationPrompt).toBe(false);

    const fallback = selectConditionProfile(store, 'DARK__CLEAR_GLASSES');
    expect(fallback.exactMatch).toBe(false);
    expect(fallback.matchedKey).toBe('BRIGHT__CLEAR_GLASSES');
    expect(fallback.needsCalibrationPrompt).toBe(true);

    const adapter = new AdaptiveEarBaseline(0.3, 60_000);
    // Feed 15 high samples -> clamped to +15% (0.345)
    for (let i = 0; i < 15; i++) {
      adapter.update({
        nowMs: i * 300,
        rawEar: 0.45,
        confidentlyOpen: true,
        freezeAdaptation: false,
      });
    }
    expect(adapter.getBaseline()).toBeCloseTo(0.345, 3);

    // Feed low samples while frozen (drowsiness) -> baseline must NOT drop
    const beforeFreeze = adapter.getBaseline();
    for (let i = 15; i < 30; i++) {
      adapter.update({
        nowMs: i * 300,
        rawEar: 0.18,
        confidentlyOpen: false,
        freezeAdaptation: true,
      });
    }
    expect(adapter.getBaseline()).toBe(beforeFreeze);
  });

  it('robustnessMatrix: computes pass rate and median time-to-alert accurately', () => {
    expect(computeMedian([1200, 2400, 1800])).toBe(1800);
    const cell = aggregateMatrixCell('Dark', 'Glasses', 'eyes_closed_2_5s', [
      {
        passed: true,
        falseAlerts: 0,
        timeToAlertMs: 2600,
        faceFoundPct: 90,
        avgFps: 24,
        avgLatencyMs: 28,
        levelCounts: { REDUCED_EYES: 10 },
      },
      {
        passed: false,
        falseAlerts: 1,
        timeToAlertMs: null,
        faceFoundPct: 70,
        avgFps: 22,
        avgLatencyMs: 32,
        levelCounts: { LIMITED: 10 },
      },
      {
        passed: true,
        falseAlerts: 0,
        timeToAlertMs: 3000,
        faceFoundPct: 80,
        avgFps: 23,
        avgLatencyMs: 30,
        levelCounts: { REDUCED_EYES: 10 },
      },
    ]);
    expect(cell.passRatePct).toBe(67);
    expect(cell.falseAlerts).toBe(1);
    expect(cell.medianTimeToAlertMs).toBe(2800);
    expect(cell.faceFoundPct).toBe(80);
  });

  it('lightingStress: seeded software degradation is 100% reproducible', () => {
    const a = makeSolidPatch(160, 140, 130, 16, 12);
    const b = makeSolidPatch(160, 140, 130, 16, 12);
    degradeRgbaBuffer(a, 16, 12, { mode: 'DARK', eyewearGlareOverlay: true, seed: 4242 }, 100);
    degradeRgbaBuffer(b, 16, 12, { mode: 'DARK', eyewearGlareOverlay: true, seed: 4242 }, 100);
    expect(Array.from(a)).toEqual(Array.from(b));
  });
});
