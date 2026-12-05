import { describe, expect, it } from 'vitest';
import {
  classifyHardBraking,
  evaluateLaneDrift,
  evaluateOverspeedAlert,
} from '../senseEngine';

describe('SENSE Engine (Overspeed, Harsh Braking & Lane Drift)', () => {
  it('fires CHIME at +10% overspeed >= 4s, VOICE at +20% >= 4s, never URGENT', () => {
    expect(evaluateOverspeedAlert({ speedKmh: 90, limitKmh: 80, durationSec: 3.5 })).toBeNull();
    expect(evaluateOverspeedAlert({ speedKmh: 90, limitKmh: 80, durationSec: 4.1 })).toBe('CHIME');
    expect(evaluateOverspeedAlert({ speedKmh: 100, limitKmh: 80, durationSec: 4.1 })).toBe('VOICE');
  });

  it('distinguishes defensive braking (hazard ahead) from harsh braking', () => {
    expect(classifyHardBraking(-3.0, false)).toBe('NONE');
    expect(classifyHardBraking(-6.2, true)).toBe('DEFENSIVE_REWARDED');
    expect(classifyHardBraking(-6.2, false)).toBe('HARSH_BRAKING');
  });

  it('alerts on unsignalled lane drift >= 1.5s and suppresses on turn signal or IMU turn', () => {
    expect(
      evaluateLaneDrift({
        lateralOffsetNorm: 0.5,
        driftDurationSec: 1.6,
        turnSignalActive: false,
        yawRateDegPerSec: 1.0,
      }).alert,
    ).toBe(true);

    const sigSupp = evaluateLaneDrift({
      lateralOffsetNorm: 0.5,
      driftDurationSec: 1.6,
      turnSignalActive: true,
      yawRateDegPerSec: 1.0,
    });
    expect(sigSupp.alert).toBe(false);
    expect(sigSupp.suppressed).toBe(true);

    const imuSupp = evaluateLaneDrift({
      lateralOffsetNorm: 0.5,
      driftDurationSec: 1.6,
      turnSignalActive: false,
      yawRateDegPerSec: 12.0,
    });
    expect(imuSupp.alert).toBe(false);
    expect(imuSupp.suppressed).toBe(true);
  });
});
