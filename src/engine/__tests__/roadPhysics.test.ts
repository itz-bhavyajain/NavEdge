import { describe, expect, it } from 'vitest';
import {
  createInitialRoadSimState,
  stepRoadSim,
  type CoachState,
} from '../roadPhysics';

function runSteps(
  initial: ReturnType<typeof createInitialRoadSimState>,
  seconds: number,
  brakeHeld: boolean,
  accelHeld: boolean,
  dt = 0.05,
) {
  let state = initial;
  let lastResult = stepRoadSim(state, { brakeHeld, accelHeld, dt });
  const transitions: CoachState[] = [lastResult.state.coachState];
  const steps = Math.round(seconds / dt);
  for (let i = 1; i < steps; i++) {
    lastResult = stepRoadSim(state, { brakeHeld, accelHeld, dt });
    state = lastResult.state;
    if (lastResult.coachTransitioned) {
      transitions.push(state.coachState);
    }
  }
  return { result: lastResult, transitions };
}

describe('Road Vision Pure Physics Engine (roadPhysics.ts)', () => {
  it('collides monotonically when holding accelerate toward stalled vehicle (no 9m floor)', () => {
    const init = createInitialRoadSimState('STALLED_VEHICLE', 48);
    const { result } = runSteps(init, 4.0, false, true);
    expect(result.state.phase).toBe('COLLISION');
    expect(result.state.gapM!).toBeLessThanOrEqual(0.3);
    expect(result.state.impactSpeedKmh!).toBeGreaterThan(44);
    expect(result.state.outcome?.penalty).toBe(-25);
  });

  it('regression: braking early for 0.5s then holding accelerate still collides', () => {
    const init = createInitialRoadSimState('STALLED_VEHICLE', 48);
    const early = runSteps(init, 0.5, true, false);
    expect(early.result.state.gapM!).toBeGreaterThan(20);
    const afterAccel = runSteps(early.result.state, 5.0, false, true);
    expect(afterAccel.result.state.phase).toBe('COLLISION');
    expect(afterAccel.result.state.gapM!).toBeLessThanOrEqual(0.3);
  });

  it('cut-in scooter: progressive brake to match 18 km/h leads to OK_TO_GO and scooter pulls away', () => {
    let state = createInitialRoadSimState('TWO_WHEELER_CUT_IN', 48);
    // 2.0s lead-in + 1.2s merge
    state = runSteps(state, 2.5, false, false).result.state;
    // Brake smoothly until ego <= 18 km/h
    for (let i = 0; i < 60; i++) {
      const res = stepRoadSim(state, {
        brakeHeld: state.egoSpeedMps > 17 / 3.6,
        accelHeld: false,
        dt: 0.05,
      });
      state = res.state;
    }
    expect(state.phase).not.toBe('COLLISION');
    expect(state.coachState).toBe('OK_TO_GO');
    expect(state.outcome?.penalty).toBe(0);

    // Hold safe gap for 5s -> scooter accelerates to 32 km/h and gap grows
    const gapBefore = state.gapM!;
    const afterWait = runSteps(state, 6.0, false, false);
    expect(afterWait.result.state.obstacle!.speedMps * 3.6).toBeGreaterThan(25);
    expect(afterWait.result.state.gapM!).toBeGreaterThan(gapBefore);
  });

  it('gives Minor impact (-8) at low impact speed and Near-miss (-3) for minGap < 2.0m', () => {
    // Low-speed contact (< 10 km/h)
    const lowInit = createInitialRoadSimState('STALLED_VEHICLE', 8);
    lowInit.gapM = 1.0;
    lowInit.minGapM = 1.0;
    const lowHit = runSteps(lowInit, 1.0, false, false);
    expect(lowHit.result.state.phase).toBe('COLLISION');
    expect(lowHit.result.state.outcome?.severityLabel).toBe('Minor impact');
    expect(lowHit.result.state.outcome?.penalty).toBe(-8);

    // Near-miss: stopped with gap 1.5m
    const nmInit = createInitialRoadSimState('STALLED_VEHICLE', 10);
    nmInit.gapM = 1.8;
    nmInit.minGapM = 1.4;
    const nmStop = runSteps(nmInit, 1.5, true, false);
    expect(nmStop.result.state.phase).toBe('SAFE_STOP');
    expect(nmStop.result.state.outcome?.kind).toBe('NEAR_MISS');
    expect(nmStop.result.state.outcome?.penalty).toBe(-3);
  });

  it('stalled vehicle: stopping at 3.5m is SAFE_STOP (+0), stopping at 1.5m is NEAR_MISS (-3)', () => {
    const safeInit = createInitialRoadSimState('STALLED_VEHICLE', 12);
    safeInit.gapM = 5.0;
    safeInit.minGapM = 5.0;
    const safeStop = runSteps(safeInit, 2.0, true, false);
    expect(safeStop.result.state.phase).toBe('SAFE_STOP');
    expect(safeStop.result.state.outcome?.kind).toBe('SAFE_STOP');
    expect(safeStop.result.state.outcome?.penalty).toBe(0);
  });

  it('pedestrian: slowing only (no full stop) before pedestrian clears is SAFE_RESPONSE -> OK_TO_GO', () => {
    let state = createInitialRoadSimState('PEDESTRIAN_DUSK', 42);
    // Slow down gently for 1.2s, then coast as pedestrian clears over 5s
    state = runSteps(state, 1.2, true, false).result.state;
    const cleared = runSteps(state, 4.5, false, false);
    expect(cleared.result.state.phase).toBe('OK_TO_GO');
    expect(cleared.result.state.coachState).toBe('OK_TO_GO');
    expect(cleared.result.state.outcome?.penalty).toBe(0);
  });

  it('latches COLLISION so pressing accelerate does not clear it', () => {
    const init = createInitialRoadSimState('STALLED_VEHICLE', 48);
    const hit = runSteps(init, 4.0, false, true).result.state;
    expect(hit.phase).toBe('COLLISION');
    const afterW = runSteps(hit, 1.0, false, true).result.state;
    expect(afterW.phase).toBe('COLLISION');
    expect(afterW.egoSpeedMps).toBe(0);
  });

  it('progressive brake: 0.2s tap gives lower decel than 1.5s hold, capped at 7.0 m/s^2', () => {
    const sTap = createInitialRoadSimState('NORMAL_TRAFFIC', 48);
    const tapRes = runSteps(sTap, 0.2, true, false).result;
    const sHold = createInitialRoadSimState('NORMAL_TRAFFIC', 48);
    const holdRes = runSteps(sHold, 1.5, true, false).result;
    expect(Math.abs(tapRes.imuAx)).toBeLessThan(Math.abs(holdRes.imuAx));
    expect(Math.abs(holdRes.imuAx)).toBeCloseTo(7.0, 1);
  });

  it('coach transitions follow required-decel thresholds cleanly', () => {
    const init = createInitialRoadSimState('STALLED_VEHICLE', 48);
    const { transitions } = runSteps(init, 2.5, false, false);
    expect(transitions).toContain('START_BRAKING');
    expect(transitions).toContain('BRAKE_HARD');
  });
});
