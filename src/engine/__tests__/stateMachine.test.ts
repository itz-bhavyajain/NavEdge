import { describe, expect, it } from 'vitest';
import { DmsStateMachine } from '../stateMachine';

function stepFrames(
  sm: DmsStateMachine,
  startMs: number,
  endMs: number,
  stepMs: number,
  overrides: Partial<{
    faceDetected: boolean;
    eyeClosed: boolean;
    opennessRatio: number;
    yawDeg: number;
    pitchDeg: number;
    perclosPercent: number;
    jawOpen: number;
    yawnDetecting: boolean;
    yawnTriggered: boolean;
    distractionSensitivity: 'Relaxed' | 'Balanced' | 'Strict';
    speedKmh: number;
    parkingMode: boolean;
    eyesOccluded: boolean;
    mouthOccluded: boolean;
    handNearFace: boolean;
    handNearEar: boolean;
    handNearEye: boolean;
    handScore: number;
    handMoving: boolean;
    coughActive: boolean;
  }> = {},
) {
  const outputs = [];
  for (let t = startMs; t <= endMs; t += stepMs) {
    outputs.push(
      sm.update({
        timestampMs: t,
        faceDetected: overrides.faceDetected ?? true,
        eyeClosed: overrides.eyeClosed ?? false,
        opennessRatio: overrides.opennessRatio,
        yawDeg: overrides.yawDeg ?? 0,
        pitchDeg: overrides.pitchDeg ?? 0,
        perclosPercent: overrides.perclosPercent ?? 0,
        jawOpen: overrides.jawOpen ?? 0,
        yawnDetecting: overrides.yawnDetecting ?? false,
        yawnTriggered: overrides.yawnTriggered ?? false,
        yawnRejectedAsTalking: false,
        microsleepHoldSec: 2.2,
        distractionSensitivity: overrides.distractionSensitivity ?? 'Balanced',
        speedKmh: overrides.speedKmh ?? 45,
        parkingMode: overrides.parkingMode ?? false,
        eyesOccluded: overrides.eyesOccluded ?? false,
        mouthOccluded: overrides.mouthOccluded ?? false,
        handNearFace: overrides.handNearFace ?? false,
        handNearEar: overrides.handNearEar ?? false,
        handNearEye: overrides.handNearEye ?? false,
        handScore: overrides.handScore ?? 0.9,
        handMoving: overrides.handMoving ?? true,
        coughActive: overrides.coughActive ?? false,
      }),
    );
  }
  return outputs;
}

describe('DmsStateMachine & Suppression Filter (Module 1.3)', () => {
  it('timers are frame-rate independent: 10 FPS vs 30 FPS fire within ±150 ms', () => {
    const runAtStep = (stepMs: number) => {
      const sm = new DmsStateMachine();
      let t = 0;
      for (; t <= 3000; t += stepMs) {
        const out = sm.update({
          timestampMs: t,
          faceDetected: true,
          eyeClosed: t >= 300,
          yawDeg: 0,
          pitchDeg: 0,
          perclosPercent: 0,
          yawnTriggered: false,
          yawnRejectedAsTalking: false,
          microsleepHoldSec: 2.2,
        });
        if (out.alertToFire?.level === 'CHIME') return t;
      }
      return -1;
    };

    const t10fps = runAtStep(100);
    const t30fps = runAtStep(33);
    expect(t10fps).toBeGreaterThan(0);
    expect(t30fps).toBeGreaterThan(0);
    expect(Math.abs(t10fps - t30fps)).toBeLessThanOrEqual(150);
  });

  it('frame-gap handling: 250 ms gap continues state; 600 ms gap is discarded', () => {
    const sm = new DmsStateMachine();
    sm.update({
      timestampMs: 1000,
      faceDetected: true,
      eyeClosed: true,
      yawDeg: 0,
      pitchDeg: 0,
      perclosPercent: 0,
      yawnTriggered: false,
      yawnRejectedAsTalking: false,
      microsleepHoldSec: 2.2,
    });
    // 250 ms gap (<= 400 ms) -> continues
    const cont = sm.update({
      timestampMs: 1250,
      faceDetected: true,
      eyeClosed: true,
      yawDeg: 0,
      pitchDeg: 0,
      perclosPercent: 0,
      yawnTriggered: false,
      yawnRejectedAsTalking: false,
      microsleepHoldSec: 2.2,
    });
    expect(cont.eyeClosureDurationSec).toBeCloseTo(0.25, 2);

    // 600 ms gap (> 400 ms) -> discarded
    const disc = sm.update({
      timestampMs: 1850,
      faceDetected: true,
      eyeClosed: true,
      yawDeg: 0,
      pitchDeg: 0,
      perclosPercent: 0,
      yawnTriggered: false,
      yawnRejectedAsTalking: false,
      microsleepHoldSec: 2.2,
    });
    expect(disc.eyeClosureDurationSec).toBeLessThan(0.35);
    expect(disc.trace.lastFrameGapMs).toBe(600);
  });

  it('lenient side/back look: 2s look -> no alert (suppressed); 4.2s -> CHIME; 6.2s -> VOICE', () => {
    const sm = new DmsStateMachine();
    stepFrames(sm, 0, 300, 100);
    const brief = stepFrames(sm, 400, 2400, 100, { yawDeg: 60 });
    expect(brief.some((o) => o.alertToFire !== null)).toBe(false);
    const release = stepFrames(sm, 2500, 2700, 100, { yawDeg: 0 });
    expect(release.some((o) => o.suppressions.some((s) => s.cause === 'shoulderCheck'))).toBe(true);

    const sm2 = new DmsStateMachine();
    stepFrames(sm2, 0, 300, 100);
    const longLook = stepFrames(sm2, 400, 6800, 100, { yawDeg: 60 });
    const levels = longLook.filter((o) => o.alertToFire !== null).map((o) => o.alertToFire!.level);
    expect(levels).toEqual(['CHIME', 'VOICE']);
  });

  it('down-look at 25° fires CHIME >= 2.0s; parking mode relaxes 5s side look to 0 alerts', () => {
    const smDown = new DmsStateMachine();
    stepFrames(smDown, 0, 200, 100);
    const downOut = stepFrames(smDown, 300, 2600, 100, { pitchDeg: 25 });
    expect(downOut.some((o) => o.alertToFire?.level === 'CHIME')).toBe(true);

    const smPark = new DmsStateMachine();
    stepFrames(smPark, 0, 200, 100, { parkingMode: true, speedKmh: 0 });
    const parkOut = stepFrames(smPark, 300, 5300, 100, {
      yawDeg: 60,
      parkingMode: true,
      speedKmh: 0,
    });
    expect(parkOut.some((o) => o.alertToFire !== null)).toBe(false);
  });

  it('scales side-look timings for Relaxed, Balanced, Strict and >= 80 km/h highway speed', () => {
    const timeToChime = (sens: 'Relaxed' | 'Balanced' | 'Strict', speedKmh = 45) => {
      const sm = new DmsStateMachine();
      stepFrames(sm, 0, 200, 100, { distractionSensitivity: sens, speedKmh });
      const out = stepFrames(sm, 300, 7000, 100, {
        yawDeg: 35,
        distractionSensitivity: sens,
        speedKmh,
      });
      return out.findIndex((o) => o.alertToFire?.level === 'CHIME');
    };
    const strictIdx = timeToChime('Strict');
    const balIdx = timeToChime('Balanced');
    const relIdx = timeToChime('Relaxed');
    const hwyIdx = timeToChime('Balanced', 90);
    expect(strictIdx).toBeLessThan(balIdx);
    expect(balIdx).toBeLessThan(relIdx);
    expect(hwyIdx).toBeLessThan(balIdx);
  });

  it('face lost while turned caps at Tier 2 unless |yaw| > 45° for >= 9s', () => {
    const sm30 = new DmsStateMachine();
    stepFrames(sm30, 0, 300, 100, { faceDetected: true, yawDeg: 30 });
    const lost30 = stepFrames(sm30, 400, 9600, 100, { faceDetected: false });
    expect(lost30.some((o) => o.alertToFire?.level === 'VOICE')).toBe(true);
    expect(lost30.some((o) => o.alertToFire?.level === 'URGENT')).toBe(false);

    const sm55 = new DmsStateMachine();
    stepFrames(sm55, 0, 300, 100, { faceDetected: true, yawDeg: 55 });
    const lost55 = stepFrames(sm55, 400, 9600, 100, { faceDetected: false });
    expect(lost55.some((o) => o.alertToFire?.level === 'URGENT')).toBe(true);
  });

  it('adjusting glasses: not triggered without confirmed hand; triggers once for 1.2s touch; never hides continuing closure', () => {
    // Low handScore (0.3) -> NOT suppressed as adjusting glasses
    const smUnconf = new DmsStateMachine();
    stepFrames(smUnconf, 0, 1200, 100, { handNearEye: true, handScore: 0.3, handMoving: true });
    const relUnconf = stepFrames(smUnconf, 1300, 1400, 100, { handNearEye: false });
    expect(relUnconf.some((o) => o.suppressions.some((s) => s.cause === 'adjustingGlasses'))).toBe(
      false,
    );

    // Confirmed hand (score 0.85, moving) for 1.2s -> suppressed once
    const smConf = new DmsStateMachine();
    stepFrames(smConf, 0, 1200, 100, { handNearEye: true, handScore: 0.85, handMoving: true });
    const relConf = stepFrames(smConf, 1300, 1400, 100, { handNearEye: false });
    expect(relConf.some((o) => o.suppressions.some((s) => s.cause === 'adjustingGlasses'))).toBe(
      true,
    );

    // Eyes closed continuing after hand leaves -> NOT suppressed, escalates normally
    const smClosed = new DmsStateMachine();
    stepFrames(smClosed, 0, 600, 100, {
      handNearEye: true,
      handScore: 0.85,
      handMoving: true,
      eyeClosed: true,
    });
    const afterLeave = stepFrames(smClosed, 700, 2600, 100, {
      handNearEye: false,
      eyeClosed: true,
    });
    expect(afterLeave.some((o) => o.alertToFire?.level === 'URGENT')).toBe(true);
  });

  it('hand-yawn confirms at 0.4s with jaw precursor, 0.8s with clue, none without', () => {
    // 0.4s with jaw precursor (> 0.25)
    const smPre = new DmsStateMachine();
    stepFrames(smPre, 0, 200, 50, { jawOpen: 0.30 });
    const occPre = stepFrames(smPre, 250, 700, 50, { mouthOccluded: true });
    expect(occPre.some((o) => o.alertToFire?.source.includes('Probable yawn'))).toBe(true);

    // 0.8s with eye-narrowing clue
    const smClue = new DmsStateMachine();
    stepFrames(smClue, 0, 200, 50, { jawOpen: 0.05 });
    const occClue = stepFrames(smClue, 250, 1100, 50, {
      mouthOccluded: true,
      opennessRatio: 0.65,
    });
    expect(occClue.some((o) => o.alertToFire?.source.includes('Probable yawn'))).toBe(true);

    // None without clue
    const smNone = new DmsStateMachine();
    stepFrames(smNone, 0, 200, 50, { jawOpen: 0.05 });
    const occNone = stepFrames(smNone, 250, 1200, 50, {
      mouthOccluded: true,
      opennessRatio: 1.0,
    });
    expect(occNone.some((o) => o.alertToFire !== null)).toBe(false);
  });
});
