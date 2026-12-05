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
    eyeLookDownAvg: number;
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
    handInLowerFrame: boolean;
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
        eyeLookDownAvg: overrides.eyeLookDownAvg ?? 0,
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
        handInLowerFrame: overrides.handInLowerFrame ?? false,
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

  it('lenient side/back look: 8s look -> no alert (suppressed); 10.2s -> CHIME; 13.2s -> VOICE', () => {
    const sm = new DmsStateMachine();
    stepFrames(sm, 0, 300, 100);
    const brief = stepFrames(sm, 400, 8400, 100, { yawDeg: 60 });
    expect(brief.some((o) => o.alertToFire !== null)).toBe(false);
    const release = stepFrames(sm, 8500, 8700, 100, { yawDeg: 0 });
    expect(release.some((o) => o.suppressions.some((s) => s.cause === 'shoulderCheck'))).toBe(true);

    const sm2 = new DmsStateMachine();
    stepFrames(sm2, 0, 300, 100);
    const longLook = stepFrames(sm2, 400, 13800, 100, { yawDeg: 60 });
    const levels = longLook.filter((o) => o.alertToFire !== null).map((o) => o.alertToFire!.level);
    expect(levels).toEqual(['CHIME', 'VOICE']);
  });

  it('reversing mode ignores side looks; < 25 km/h chimes once for side look without VOICE/URGENT', () => {
    // Reversing (parkingMode: true) -> 0 alerts even for 15s side look
    const smRev = new DmsStateMachine();
    stepFrames(smRev, 0, 200, 100, { parkingMode: true, speedKmh: 5 });
    const revOut = stepFrames(smRev, 300, 15500, 100, {
      yawDeg: 60,
      parkingMode: true,
      speedKmh: 5,
    });
    expect(revOut.some((o) => o.alertToFire !== null)).toBe(false);

    // Under 25 km/h (speedKmh: 20) -> only CHIME once, never VOICE or URGENT
    const smSlow = new DmsStateMachine();
    stepFrames(smSlow, 0, 200, 100, { speedKmh: 20 });
    const slowOut = stepFrames(smSlow, 300, 21000, 100, {
      yawDeg: 60,
      speedKmh: 20,
    });
    const slowLevels = slowOut.filter((o) => o.alertToFire !== null).map((o) => o.alertToFire!.level);
    expect(slowLevels).toEqual(['CHIME']);
  });

  it('down-look at 25° fires CHIME >= 4.0s; parking mode relaxes 10s side look to 0 alerts', () => {
    const smDown = new DmsStateMachine();
    stepFrames(smDown, 0, 200, 100);
    const briefDown = stepFrames(smDown, 300, 3500, 100, { pitchDeg: 25 });
    expect(briefDown.some((o) => o.alertToFire !== null)).toBe(false);
    const fullDown = stepFrames(smDown, 3600, 4600, 100, { pitchDeg: 25 });
    expect(fullDown.some((o) => o.alertToFire?.level === 'CHIME')).toBe(true);

    const smPark = new DmsStateMachine();
    stepFrames(smPark, 0, 200, 100, { parkingMode: true, speedKmh: 0 });
    const parkOut = stepFrames(smPark, 300, 10300, 100, {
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
      const out = stepFrames(sm, 300, 17000, 100, {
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

  it('face lost while turned caps at Tier 2 unless |yaw| > 45° for >= 16s', () => {
    const sm30 = new DmsStateMachine();
    stepFrames(sm30, 0, 300, 100, { faceDetected: true, yawDeg: 30 });
    const lost30 = stepFrames(sm30, 400, 16800, 100, { faceDetected: false });
    expect(lost30.some((o) => o.alertToFire?.level === 'VOICE')).toBe(true);
    expect(lost30.some((o) => o.alertToFire?.level === 'URGENT')).toBe(false);

    const sm55 = new DmsStateMachine();
    stepFrames(sm55, 0, 300, 100, { faceDetected: true, yawDeg: 55 });
    const lost55 = stepFrames(sm55, 400, 16800, 100, { faceDetected: false });
    expect(lost55.some((o) => o.alertToFire?.level === 'URGENT')).toBe(true);
  });

  it('phone on ear (>= 8.0s) with 400ms dropouts escalates to URGENT, while < 3.5s ear scratch does not alert', () => {
    // Brief 2.5s ear/face scratch -> 0 alerts
    const smScratch = new DmsStateMachine();
    const scratchOut = stepFrames(smScratch, 0, 2500, 100, { handNearEar: true });
    expect(scratchOut.some((o) => o.alertToFire !== null)).toBe(false);

    // Sustained phone on ear with brief 400ms dropouts -> 3.5s CHIME / 5.5s VOICE / 8.0s URGENT
    const smEar = new DmsStateMachine();
    const earLevels: string[] = [];
    for (let t = 0; t <= 9500; t += 100) {
      const drop = (t >= 1500 && t < 1900) || (t >= 5800 && t < 6200);
      const out = smEar.update({
        timestampMs: t,
        faceDetected: true,
        eyeClosed: false,
        yawDeg: 0,
        pitchDeg: 0,
        perclosPercent: 0,
        yawnTriggered: false,
        yawnRejectedAsTalking: false,
        microsleepHoldSec: 2.2,
        handNearEar: !drop,
      });
      if (out.alertToFire) earLevels.push(out.alertToFire.level);
    }
    expect(earLevels).toEqual(['CHIME', 'VOICE', 'URGENT']);

    // Phone-in-hand in chest zone + slight downward gaze (7° + eyeLookDown 0.38) -> URGENT at 7.5s
    const smUse = new DmsStateMachine();
    const useOut = stepFrames(smUse, 0, 8000, 100, {
      pitchDeg: 7,
      eyeLookDownAvg: 0.38,
      handInLowerFrame: true,
    });
    const useLevels = useOut.filter((o) => o.alertToFire !== null).map((o) => o.alertToFire!.level);
    expect(useLevels).toEqual(['CHIME', 'VOICE', 'URGENT']);
  });

  it('11° pitch-down + face lost while looking far down reaches 4s CHIME / 6s VOICE / 8s URGENT without NO_FACE', () => {
    const sm = new DmsStateMachine();
    const first = stepFrames(sm, 0, 2000, 100, { faceDetected: true, pitchDeg: 11 });
    // Face drops at 2.1s while tilted down -> must continue timer without flipping to NO_FACE
    const lost = stepFrames(sm, 2100, 8500, 100, { faceDetected: false });
    const all = [...first, ...lost];
    expect(all.some((o) => o.driverState === 'NO_FACE')).toBe(false);
    const levels = all.filter((o) => o.alertToFire !== null).map((o) => o.alertToFire!.level);
    expect(levels).toEqual(['CHIME', 'VOICE', 'URGENT']);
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

  it('hand-yawn confirms at 0.4s with jaw precursor, 0.8s with clue, none without (fires alert on 2nd yawn)', () => {
    // 0.4s with jaw precursor (> 0.25) -> 1st yawn recorded, 2nd fires alert
    const smPre = new DmsStateMachine();
    stepFrames(smPre, 0, 200, 50, { jawOpen: 0.30 });
    const occPre1 = stepFrames(smPre, 250, 700, 50, { mouthOccluded: true });
    expect(occPre1.some((o) => o.infoEvents.some((e) => e.title.includes('Single hand-yawn')))).toBe(true);
    stepFrames(smPre, 750, 950, 50, { mouthOccluded: false, jawOpen: 0.30 });
    const occPre2 = stepFrames(smPre, 1000, 1500, 50, { mouthOccluded: true });
    expect(occPre2.some((o) => o.alertToFire?.source.includes('Probable yawn'))).toBe(true);

    // 0.8s with eye-narrowing clue -> 2nd yawn fires alert
    const smClue = new DmsStateMachine();
    stepFrames(smClue, 0, 200, 50, { jawOpen: 0.05 });
    const occClue1 = stepFrames(smClue, 250, 1100, 50, {
      mouthOccluded: true,
      opennessRatio: 0.65,
    });
    expect(occClue1.some((o) => o.infoEvents.some((e) => e.title.includes('Single hand-yawn')))).toBe(true);
    stepFrames(smClue, 1150, 1300, 50, { mouthOccluded: false, jawOpen: 0.05 });
    const occClue2 = stepFrames(smClue, 1350, 2250, 50, {
      mouthOccluded: true,
      opennessRatio: 0.65,
    });
    expect(occClue2.some((o) => o.alertToFire?.source.includes('Probable yawn'))).toBe(true);

    // None without clue
    const smNone = new DmsStateMachine();
    stepFrames(smNone, 0, 200, 50, { jawOpen: 0.05 });
    const occNone = stepFrames(smNone, 250, 1200, 50, {
      mouthOccluded: true,
      opennessRatio: 1.0,
    });
    expect(occNone.some((o) => o.alertToFire !== null)).toBe(false);
  });

  it('fires 2nd yawn VOICE alert even 3s after a distraction VOICE alert, and blocks Phone Use during hand-over-mouth', () => {
    const sm = new DmsStateMachine();
    // 1st yawn earlier in session (quietly logged)
    sm.update({
      timestampMs: 0,
      faceDetected: true,
      eyeClosed: false,
      yawDeg: 0,
      pitchDeg: 0,
      perclosPercent: 0,
      yawnTriggered: true,
      yawnRejectedAsTalking: false,
      microsleepHoldSec: 2.2,
    });
    stepFrames(sm, 100, 6200, 100, { pitchDeg: 22 });
    stepFrames(sm, 6300, 9400, 100, { pitchDeg: 0 });
    const yawnOut = sm.update({
      timestampMs: 9500,
      faceDetected: true,
      eyeClosed: false,
      yawDeg: 0,
      pitchDeg: 0,
      perclosPercent: 0,
      yawnTriggered: true,
      yawnRejectedAsTalking: false,
      microsleepHoldSec: 2.2,
    });
    expect(yawnOut.alertToFire?.category).toBe('YAWN');
    expect(yawnOut.alertToFire?.level).toBe('VOICE');

    const sm2 = new DmsStateMachine();
    stepFrames(sm2, 0, 200, 100, { jawOpen: 0.35 });
    const occ = stepFrames(sm2, 300, 5000, 100, {
      mouthOccluded: true,
      handInLowerFrame: true,
      pitchDeg: 8,
    });
    expect(occ.some((o) => o.alertToFire?.source.includes('Phone use'))).toBe(false);
  });

  it('Park Gear (PARK) turns off all safety/distraction alerts, and trainedHandYawnMatch confirms yawn in 0.4s', () => {
    const smPark = new DmsStateMachine();
    const parkOut = Array.from({ length: 80 }, (_, i) =>
      smPark.update({
        timestampMs: i * 100,
        faceDetected: true,
        eyeClosed: true,
        yawDeg: 45,
        pitchDeg: 25,
        perclosPercent: 50,
        yawnTriggered: true,
        yawnRejectedAsTalking: false,
        microsleepHoldSec: 2.2,
        gear: 'PARK',
        handNearEar: true,
      }),
    );
    expect(parkOut.some((o) => o.alertToFire !== null)).toBe(false);

    // Trained hand-yawn match confirms YAWN_PROBABLE in 0.4s (alert fires on 2nd yawn) without triggering Phone Use
    const smTrained = new DmsStateMachine();
    const out1 = Array.from({ length: 10 }, (_, i) =>
      smTrained.update({
        timestampMs: i * 100,
        faceDetected: true,
        eyeClosed: false,
        yawDeg: 0,
        pitchDeg: 8,
        perclosPercent: 0,
        yawnTriggered: false,
        yawnRejectedAsTalking: false,
        microsleepHoldSec: 2.2,
        trainedHandYawnMatch: true,
        handInLowerFrame: true,
      }),
    );
    expect(out1.some((o) => o.infoEvents.some((e) => e.title.includes('Single hand-yawn')))).toBe(true);
    smTrained.update({
      timestampMs: 1100,
      faceDetected: true,
      eyeClosed: false,
      yawDeg: 0,
      pitchDeg: 8,
      perclosPercent: 0,
      yawnTriggered: false,
      yawnRejectedAsTalking: false,
      microsleepHoldSec: 2.2,
      trainedHandYawnMatch: false,
      handInLowerFrame: false,
    });
    const out2 = Array.from({ length: 10 }, (_, i) =>
      smTrained.update({
        timestampMs: 1200 + i * 100,
        faceDetected: true,
        eyeClosed: false,
        yawDeg: 0,
        pitchDeg: 8,
        perclosPercent: 0,
        yawnTriggered: false,
        yawnRejectedAsTalking: false,
        microsleepHoldSec: 2.2,
        trainedHandYawnMatch: true,
        handInLowerFrame: true,
      }),
    );
    expect(out2.some((o) => o.alertToFire?.category === 'YAWN')).toBe(true);
    expect([...out1, ...out2].some((o) => o.alertToFire?.source.includes('Phone use'))).toBe(false);
  });

  it('blocks Hand-Yawn / Fatigue detected when handNearEar is true and mouthOccluded is false', () => {
    const sm = new DmsStateMachine();
    const out = Array.from({ length: 42 }, (_, i) =>
      sm.update({
        timestampMs: i * 100,
        faceDetected: true,
        eyeClosed: false,
        yawDeg: 0,
        pitchDeg: 0,
        perclosPercent: 0,
        yawnTriggered: false,
        yawnRejectedAsTalking: false,
        microsleepHoldSec: 2.2,
        handNearEar: true,
        mouthOccluded: false,
        trainedHandYawnMatch: true,
        opennessRatio: 0.9,
        jawOpen: 0.05,
      }),
    );
    expect(out.some((o) => o.mouthOcclusionClass === 'YAWN_PROBABLE')).toBe(false);
    expect(out.some((o) => o.alertToFire?.category === 'YAWN')).toBe(false);
    expect(out.some((o) => o.alertToFire?.message === 'Phone call posture')).toBe(true);
  });
});
