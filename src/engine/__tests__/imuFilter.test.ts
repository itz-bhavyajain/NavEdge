import { describe, expect, it } from 'vitest';
import { evaluateImuRoadFilter, simulateImuStep } from '../imuFilter';

describe('IMU Ego-Motion & Corridor Filter', () => {
  it('alerts on verified ego-corridor hazard when TTC <= threshold', () => {
    const res = evaluateImuRoadFilter({
      ttcSeconds: 1.5,
      ttcThresholdSec: 2.2,
      inEgoCorridorPct: 78,
      yawRateDegPerSec: 1.5,
      imuFilterEnabled: true,
    });
    expect(res.shouldAlert).toBe(true);
    expect(res.suppressed).toBe(false);
  });

  it('suppresses safe parallel passing outside ego corridor (<25%)', () => {
    const res = evaluateImuRoadFilter({
      ttcSeconds: 1.8,
      ttcThresholdSec: 2.2,
      inEgoCorridorPct: 10,
      yawRateDegPerSec: 2.0,
      imuFilterEnabled: true,
    });
    expect(res.shouldAlert).toBe(false);
    expect(res.suppressed).toBe(true);
  });

  it('suppresses ego-turning sweep when |yawRate| > 12 deg/s', () => {
    const res = evaluateImuRoadFilter({
      ttcSeconds: 1.6,
      ttcThresholdSec: 2.2,
      inEgoCorridorPct: 65,
      yawRateDegPerSec: 18.4,
      imuFilterEnabled: true,
    });
    expect(res.shouldAlert).toBe(false);
    expect(res.suppressed).toBe(true);
  });

  it('triggers generic proximity alert when IMU filter is OFF', () => {
    const res = evaluateImuRoadFilter({
      ttcSeconds: 2.6,
      ttcThresholdSec: 2.2,
      inEgoCorridorPct: 5,
      yawRateDegPerSec: 18.0,
      imuFilterEnabled: false,
    });
    expect(res.shouldAlert).toBe(true);
    expect(res.suppressed).toBe(false);
  });

  it('simulates strong negative longitudinal deceleration for DEFENSIVE_BRAKE', () => {
    const imu = simulateImuStep('DEFENSIVE_BRAKE', 45, 1.0);
    expect(imu.ax).toBeLessThan(-5);
  });
});
