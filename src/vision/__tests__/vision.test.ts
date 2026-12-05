import { describe, expect, it } from 'vitest';
import {
  computeEarMetrics,
  computeSingleEyeEar,
  evaluateEyeClosureFusion,
  EyeClosureHysteresis,
} from '../ear';
import { AsymmetricSmoother, MedianOf3Filter } from '../filters';
import {
  LEFT_EYE_EAR_INDICES,
  MOUTH_MAR_INDICES,
  RIGHT_EYE_EAR_INDICES,
  type Point2D,
} from '../landmarkIndices';
import { YawnDetector, computeMar } from '../mar';
import { DmsStateMachine } from '../../engine/stateMachine';
import { applyNeutralPose, decomposeTransformationMatrix } from '../headPose';
import { PerclosWindow } from '../perclos';
import { analyzeEyeGlare } from '../glare';
import { HandTemporalHold, analyzeHandFaceSpatial } from '../handAnalysis';

function makeBlankLandmarks(count = 478): Point2D[] {
  return Array.from({ length: count }, () => ({ x: 0.5, y: 0.5 }));
}

describe('EAR math & fusion modes', () => {
  it('computes open-eye and closed-eye EAR accurately with aspect-ratio scaling', () => {
    const lm = makeBlankLandmarks();
    const [p1, p2, p3, p4, p5, p6] = LEFT_EYE_EAR_INDICES;
    lm[p1] = { x: 0.2, y: 0.5 };
    lm[p4] = { x: 0.4, y: 0.5 };
    lm[p2] = { x: 0.25, y: 0.47 };
    lm[p6] = { x: 0.25, y: 0.53 };
    lm[p3] = { x: 0.35, y: 0.47 };
    lm[p5] = { x: 0.35, y: 0.53 };

    const openEar = computeSingleEyeEar(lm, LEFT_EYE_EAR_INDICES, 1);
    expect(openEar).toBeCloseTo(0.3, 4);

    lm[p2] = { x: 0.25, y: 0.495 };
    lm[p6] = { x: 0.25, y: 0.505 };
    lm[p3] = { x: 0.35, y: 0.495 };
    lm[p5] = { x: 0.35, y: 0.505 };

    const closedEar = computeSingleEyeEar(lm, LEFT_EYE_EAR_INDICES, 1);
    expect(closedEar).toBeCloseTo(0.05, 4);

    const [r1, r2, r3, r4, r5, r6] = RIGHT_EYE_EAR_INDICES;
    lm[r1] = lm[p1]!;
    lm[r2] = lm[p2]!;
    lm[r3] = lm[p3]!;
    lm[r4] = lm[p4]!;
    lm[r5] = lm[p5]!;
    lm[r6] = lm[p6]!;

    const fused = computeEarMetrics(lm, 1, 0.8, 0.8, {
      opennessRatioThreshold: 0.6,
      leftBaseline: 0.3,
      rightBaseline: 0.3,
      fusionMode: 'AND',
    });
    expect(fused.avgEar).toBeCloseTo(0.05, 4);
    expect(fused.eyeClosed).toBe(true);
  });

  it('handles AND, OR, BLENDSHAPE_ONLY, and >40% noisy EAR jump fallback', () => {
    const baseOpts = {
      opennessRatioThreshold: 0.6,
      leftBaseline: 0.3,
      rightBaseline: 0.3,
    };

    // Low EAR (0.14 / 0.30 = 0.46 < 0.60) but clean open blendshape (0.1)
    const andRes = evaluateEyeClosureFusion({
      leftEar: 0.14,
      rightEar: 0.14,
      smoothedAvgEar: 0.14,
      eyeBlinkLeft: 0.1,
      eyeBlinkRight: 0.1,
      options: { ...baseOpts, fusionMode: 'AND' },
    });
    expect(andRes.eyeClosed).toBe(false);

    const orRes = evaluateEyeClosureFusion({
      leftEar: 0.14,
      rightEar: 0.14,
      smoothedAvgEar: 0.14,
      eyeBlinkLeft: 0.1,
      eyeBlinkRight: 0.1,
      options: { ...baseOpts, fusionMode: 'OR' },
    });
    expect(orRes.eyeClosed).toBe(true);

    const blendOnly = evaluateEyeClosureFusion({
      leftEar: 0.30,
      rightEar: 0.30,
      smoothedAvgEar: 0.30,
      eyeBlinkLeft: 0.65,
      eyeBlinkRight: 0.65,
      options: { ...baseOpts, fusionMode: 'BLENDSHAPE_ONLY' },
    });
    expect(blendOnly.eyeClosed).toBe(true);

    // Noisy EAR jump > 40% (0.30 -> 0.10) with clean open blendshape (0.05) -> trusts blendshape
    const jumpRes = evaluateEyeClosureFusion({
      leftEar: 0.10,
      rightEar: 0.10,
      smoothedAvgEar: 0.10,
      eyeBlinkLeft: 0.05,
      eyeBlinkRight: 0.05,
      options: { ...baseOpts, fusionMode: 'OR', prevRawAvgEar: 0.30 },
    });
    expect(jumpRes.landmarksUnreliable).toBe(true);
    expect(jumpRes.eyeClosed).toBe(false);
  });

  it('asymmetric smoothing + hysteresis ends a 0.2s blink within 100ms of reopening', () => {
    const median3 = new MedianOf3Filter();
    const asym = new AsymmetricSmoother();
    const hyst = new EyeClosureHysteresis();

    // Open baseline at 0.30
    for (let i = 0; i < 4; i++) {
      const s = asym.update(median3.update(0.30), 0.75, 0.4);
      expect(hyst.update(s / 0.3 < 0.6, s / 0.3, 0.6, 'EAR_ONLY')).toBe(false);
    }

    // 200ms blink (6 frames @ 33ms) at 0.10
    for (let i = 0; i < 6; i++) {
      const s = asym.update(median3.update(0.10), 0.75, 0.4);
      hyst.update(s / 0.3 < 0.6, s / 0.3, 0.6, 'EAR_ONLY');
    }

    // Reopen to 0.30: within 3 frames (~99ms) must be open
    let reopenedAtFrame = -1;
    for (let i = 1; i <= 3; i++) {
      const s = asym.update(median3.update(0.30), 0.75, 0.4);
      const closed = hyst.update(s / 0.3 < 0.6, s / 0.3, 0.6, 'EAR_ONLY');
      if (!closed && reopenedAtFrame === -1) reopenedAtFrame = i;
    }
    expect(reopenedAtFrame).toBeGreaterThan(0);
    expect(reopenedAtFrame).toBeLessThanOrEqual(3);
  });
});

describe('Glare & tinted sunglasses detection', () => {
  it('flags glare when > 18% saturated, and darkEyesDetected only when eyes are much darker than cheek', () => {
    const bright = new Uint8ClampedArray(16 * 4).fill(250);
    expect(analyzeEyeGlare(bright).glareDetected).toBe(true);
    expect(analyzeEyeGlare(bright).darkEyesDetected).toBe(false);

    // Dim indoor room with transparent glasses: both eyes (~42) and cheek (~50) are dim -> NOT sunglasses
    const dimTransparent = new Uint8ClampedArray(16 * 4).fill(42);
    expect(analyzeEyeGlare(dimTransparent, 50).darkEyesDetected).toBe(false);

    // Dark tinted sunglasses: eyes (~30) much darker than lit cheek (~110) -> sunglasses!
    const tinted = new Uint8ClampedArray(16 * 4).fill(30);
    expect(analyzeEyeGlare(tinted, 110).darkEyesDetected).toBe(true);
  });
});

describe('PERCLOS time-weighted window', () => {
  it('computes time-weighted closure percentage invariant to irregular FPS', () => {
    const win = new PerclosWindow(30_000);
    win.push(0, false);
    win.push(2_000, false);
    win.push(5_000, false);
    win.push(10_000, true);
    win.push(20_000, false);
    win.push(22_000, false);
    win.push(24_000, false);
    win.push(26_000, false);
    const pct = win.push(30_000, false);
    expect(pct).toBeCloseTo(33.333, 1);
  });
});

describe('Head-pose decomposition', () => {
  it('extracts yaw, pitch, roll from known column-major rotation matrices', () => {
    const degToRad = Math.PI / 180;
    const y = 30 * degToRad;
    const yawMatrix = [
      Math.cos(y), 0, -Math.sin(y), 0,
      0, 1, 0, 0,
      Math.sin(y), 0, Math.cos(y), 0,
      0, 0, 0, 1,
    ];
    const yawPose = decomposeTransformationMatrix(yawMatrix);
    expect(yawPose.yaw).toBeCloseTo(30, 3);

    const p = 20 * degToRad;
    const pitchMatrix = [
      1, 0, 0, 0,
      0, Math.cos(p), Math.sin(p), 0,
      0, -Math.sin(p), Math.cos(p), 0,
      0, 0, 0, 1,
    ];
    expect(decomposeTransformationMatrix(pitchMatrix).pitch).toBeCloseTo(20, 3);

    const rel = applyNeutralPose({ yaw: 28, pitch: 22, roll: 2 }, { yaw: 3, pitch: 2, roll: 0 });
    expect(rel.yaw).toBeCloseTo(25, 4);
    expect(rel.pitch).toBeCloseTo(20, 4);
  });
});

describe('Yawn vs Talking discrimination (0.8s confirm, 1.5s talking window)', () => {
  it('confirms yawn at >= 0.8s, rejects talking, and accepts yawn after talking', () => {
    const lm = makeBlankLandmarks();
    lm[MOUTH_MAR_INDICES.left] = { x: 0.4, y: 0.7 };
    lm[MOUTH_MAR_INDICES.right] = { x: 0.6, y: 0.7 };
    lm[MOUTH_MAR_INDICES.top] = { x: 0.5, y: 0.6 };
    lm[MOUTH_MAR_INDICES.bottom] = { x: 0.5, y: 0.8 };
    expect(computeMar(lm, 1)).toBeCloseTo(1.0, 4);

    const detector = new YawnDetector(800, 1500);
    expect(detector.update(true, 1000).yawnTriggered).toBe(false);
    const res = detector.update(true, 1850);
    expect(res.isYawning).toBe(true);
    expect(res.yawnTriggered).toBe(true);

    // Rapid talking in 1.5s window -> rejected
    detector.reset();
    detector.update(true, 5000);
    detector.update(false, 5200);
    detector.update(true, 5400);
    detector.update(false, 5600);
    detector.update(true, 5800);
    const talkRes = detector.update(true, 6700);
    expect(talkRes.yawnTriggered).toBe(false);
    expect(talkRes.rejectedAsTalking).toBe(true);

    // Close mouth and wait > 1.5s so talking window clears, then yawn
    detector.update(false, 6800);
    detector.update(true, 8500);
    const afterTalk = detector.update(true, 9350);
    expect(afterTalk.yawnTriggered).toBe(true);
  });

  it('suppresses talking (isSpeechActive=true, jawOpen 0.25-0.50) and logs Talking / conversation detected, while silent >=1.1s yawn confirms', () => {
    const detector = new YawnDetector();
    const sm = new DmsStateMachine();

    // Talking with speech active and normal talking jawOpen (0.25-0.50)
    const talkSeq = [0.25, 0.46, 0.32, 0.49, 0.46, 0.48, 0.50];
    let lastSuppressed = false;
    let loggedTitle = '';

    talkSeq.forEach((jawOpen, idx) => {
      const t = 1000 + idx * 250;
      const mouthOpen = jawOpen >= 0.45;
      const yRes = detector.update(mouthOpen, t, {
        jawOpen,
        mouthWidth: 0.2,
        isSpeechActive: true,
      });
      expect(yRes.yawnTriggered).toBe(false);
      expect(yRes.isYawning).toBe(false);

      const smOut = sm.update({
        timestampMs: t,
        faceDetected: true,
        eyeClosed: false,
        yawDeg: 0,
        pitchDeg: 0,
        perclosPercent: 0,
        jawOpen,
        mar: 0.4,
        yawnDetecting: yRes.isDetecting,
        yawnTriggered: yRes.yawnTriggered,
        yawnRejectedAsTalking: yRes.rejectedAsTalking,
        yawnSuppressedBySpeech: yRes.suppressedBySpeech,
        isSpeechActive: true,
        microsleepHoldSec: 2.2,
      });
      expect(smOut.alertToFire).toBeNull();
      const sup = smOut.suppressions.find((s) => s.cause === 'talkingFilter');
      if (sup) {
        lastSuppressed = true;
        loggedTitle = sup.title;
      }
    });

    expect(lastSuppressed).toBe(true);
    expect(loggedTitle).toBe('Talking / conversation detected');

    // Silent sustained wide yawn (>= 1.1s) after speech clears confirms cleanly
    detector.reset();
    expect(detector.update(true, 5000, { jawOpen: 0.55, mouthWidth: 0.2, isSpeechActive: false }).yawnTriggered).toBe(false);
    expect(detector.update(true, 5800, { jawOpen: 0.56, mouthWidth: 0.2, isSpeechActive: false }).yawnTriggered).toBe(false);
    const silentYawn = detector.update(true, 6150, {
      jawOpen: 0.56,
      mouthWidth: 0.2,
      isSpeechActive: false,
    });
    expect(silentYawn.isYawning).toBe(true);
    expect(silentYawn.yawnTriggered).toBe(true);
  });

  it('allows unmistakable ultra-wide sustained yawn (>= 0.68 for >= 1.3s) even if speech is active', () => {
    const detector = new YawnDetector();
    expect(detector.update(true, 1000, { jawOpen: 0.70, mouthWidth: 0.2, isSpeechActive: true }).yawnTriggered).toBe(false);
    expect(detector.update(true, 1900, { jawOpen: 0.72, mouthWidth: 0.21, isSpeechActive: true }).yawnTriggered).toBe(false);
    const confirmed = detector.update(true, 2350, { jawOpen: 0.71, mouthWidth: 0.2, isSpeechActive: true });
    expect(confirmed.isYawning).toBe(true);
    expect(confirmed.yawnTriggered).toBe(true);
  });
});

describe('Hand temporal hold & phone-ear fallback (Module 1.2)', () => {
  it('holds last hand landmarks for 450ms (750ms low-FPS) on missed frames', () => {
    const hold = new HandTemporalHold();
    const hand = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
    expect(hold.update([hand], 1000).hands.length).toBe(1);
    // Missed frame within 450ms -> held
    expect(hold.update([], 1400).hands.length).toBe(1);
    // Missed frame after 450ms -> cleared
    expect(hold.update([], 1500).hands.length).toBe(0);
    // Low-FPS 750ms hold
    expect(hold.update([hand], 2000, 1, 750).hands.length).toBe(1);
    expect(hold.update([], 2700, 1, 750).hands.length).toBe(1);
    expect(hold.update([], 2800, 1, 750).hands.length).toBe(0);
  });

  it('detects hand near ear when face is lost using frame side / last face box', () => {
    const sideHand = Array.from({ length: 21 }, () => ({ x: 0.2, y: 0.5 }));
    const res = analyzeHandFaceSpatial(null, [sideHand], {
      minX: 0.3,
      maxX: 0.7,
      minY: 0.2,
      maxY: 0.8,
    });
    expect(res.handNearEarRaw).toBe(true);
  });
});
