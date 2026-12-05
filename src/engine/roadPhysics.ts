import type { RoadScenarioId } from '../types/edge';

export type CoachState =
  | 'CLEAR'
  | 'PREPARE'
  | 'START_BRAKING'
  | 'BRAKE_HARD'
  | 'EASE_OFF'
  | 'OK_TO_GO'
  | 'COLLISION';

export type RoadPhase = 'CRUISE' | 'ACTIVE' | 'OK_TO_GO' | 'SAFE_STOP' | 'COLLISION';

export interface RoadObstacleState {
  type: 'SCOOTER' | 'TRUCK' | 'PEDESTRIAN' | 'CAR';
  speedMps: number;
  lateralOffset: number; // 0 = center of ego lane, |lat| <= 0.45 = inLane
  inLane: boolean;
  tippedOver?: boolean;
}

export interface RoadEpisodeOutcome {
  kind: 'COLLISION' | 'NEAR_MISS' | 'SAFE_STOP' | 'SAFE_RESPONSE';
  severityLabel: string;
  penalty: number; // negative for deductions, 0 for safe
  impactSpeedKmh?: number;
  minGapM: number;
  proactive: boolean;
  tip: string;
}

export interface RoadSimState {
  scenario: RoadScenarioId;
  elapsedSec: number;
  egoSpeedMps: number;
  gapM: number | null;
  obstacle: RoadObstacleState | null;
  phase: RoadPhase;
  minGapM: number;
  impactSpeedKmh: number | null;
  impactTimerSec: number;
  brakeHoldSec: number;
  safeHoldSec: number;
  proactiveBraked: boolean;
  coachState: CoachState;
  outcome: RoadEpisodeOutcome | null;
  cutInSide: 1 | -1;
}

export interface RoadSimInput {
  brakeHeld: boolean;
  accelHeld: boolean;
  dt: number;
  cruiseSpeedKmh?: number;
  overspeedLimitKmh?: number;
}

export interface RoadSimStepResult {
  state: RoadSimState;
  closingSpeedMps: number;
  ttcSeconds: number | null;
  requiredDecelMps2: number;
  safeGapM: number;
  imuAx: number;
  nearMiss: boolean;
  coachTransitioned: boolean;
}

export const COACH_MESSAGES: Record<CoachState, string> = {
  CLEAR: 'Clear — maintain speed',
  PREPARE: 'Hazard ahead — ease off',
  START_BRAKING: 'START BRAKING — [B]',
  BRAKE_HARD: 'BRAKE HARD NOW!',
  EASE_OFF: 'Good — ease off the brake, keep the gap',
  OK_TO_GO: "Safe gap — you're OK to go. Press [W] to resume speed.",
  COLLISION: 'COLLISION',
};

export function createInitialRoadSimState(
  scenario: RoadScenarioId,
  initialSpeedKmh = 48,
  cutInSide: 1 | -1 = 1,
): RoadSimState {
  const egoSpeedMps = Math.max(0, initialSpeedKmh / 3.6);

  if (scenario === 'STALLED_VEHICLE') {
    return {
      scenario,
      elapsedSec: 0,
      egoSpeedMps,
      gapM: 38,
      obstacle: { type: 'TRUCK', speedMps: 0, lateralOffset: 0, inLane: true },
      phase: 'ACTIVE',
      minGapM: 38,
      impactSpeedKmh: null,
      impactTimerSec: 0,
      brakeHoldSec: 0,
      safeHoldSec: 0,
      proactiveBraked: false,
      coachState: 'CLEAR',
      outcome: null,
      cutInSide,
    };
  }

  if (scenario === 'TWO_WHEELER_CUT_IN') {
    return {
      scenario,
      elapsedSec: 0,
      egoSpeedMps,
      gapM: 22,
      obstacle: {
        type: 'SCOOTER',
        speedMps: 18 / 3.6,
        lateralOffset: cutInSide * 0.95,
        inLane: false,
      },
      phase: 'CRUISE',
      minGapM: 22,
      impactSpeedKmh: null,
      impactTimerSec: 0,
      brakeHoldSec: 0,
      safeHoldSec: 0,
      proactiveBraked: false,
      coachState: 'CLEAR',
      outcome: null,
      cutInSide,
    };
  }

  if (scenario === 'PEDESTRIAN_DUSK') {
    return {
      scenario,
      elapsedSec: 0,
      egoSpeedMps,
      gapM: 30,
      obstacle: {
        type: 'PEDESTRIAN',
        speedMps: 0.4,
        lateralOffset: -0.95,
        inLane: false,
      },
      phase: 'CRUISE',
      minGapM: 30,
      impactSpeedKmh: null,
      impactTimerSec: 0,
      brakeHoldSec: 0,
      safeHoldSec: 0,
      proactiveBraked: false,
      coachState: 'CLEAR',
      outcome: null,
      cutInSide,
    };
  }

  if (scenario === 'DEFENSIVE_BRAKE') {
    return {
      scenario,
      elapsedSec: 0,
      egoSpeedMps,
      gapM: 24,
      obstacle: {
        type: 'CAR',
        speedMps: 40 / 3.6,
        lateralOffset: 0,
        inLane: true,
      },
      phase: 'ACTIVE',
      minGapM: 24,
      impactSpeedKmh: null,
      impactTimerSec: 0,
      brakeHoldSec: 0,
      safeHoldSec: 0,
      proactiveBraked: false,
      coachState: 'CLEAR',
      outcome: null,
      cutInSide,
    };
  }

  // NORMAL_TRAFFIC, SAFE_PARALLEL_PASS, LANE_DRIFT: no in-lane collision hazard
  return {
    scenario,
    elapsedSec: 0,
    egoSpeedMps,
    gapM: null,
    obstacle: null,
    phase: 'CRUISE',
    minGapM: 99,
    impactSpeedKmh: null,
    impactTimerSec: 0,
    brakeHoldSec: 0,
    safeHoldSec: 0,
    proactiveBraked: false,
    coachState: 'CLEAR',
    outcome: null,
    cutInSide,
  };
}

function classifyCollisionPenalty(
  impactSpeedKmh: number,
  isPedestrian: boolean,
): { severityLabel: string; penalty: number } {
  if (isPedestrian || impactSpeedKmh > 25) {
    return { severityLabel: 'Severe impact', penalty: -25 };
  }
  if (impactSpeedKmh >= 10) {
    return { severityLabel: 'Moderate impact', penalty: -15 };
  }
  return { severityLabel: 'Minor impact', penalty: -8 };
}

export function stepRoadSim(
  prev: RoadSimState,
  input: RoadSimInput,
): RoadSimStepResult {
  const dt = Math.max(0.001, Math.min(0.1, input.dt));
  const cruiseMps = Math.min(
    input.cruiseSpeedKmh ?? 48,
    input.overspeedLimitKmh ?? 80,
  ) / 3.6;

  // Deep-copy mutable nested obstacle
  const next: RoadSimState = {
    ...prev,
    elapsedSec: prev.elapsedSec + dt,
    obstacle: prev.obstacle ? { ...prev.obstacle } : null,
  };

  // LATCHED COLLISION: [W] must NOT clear it; ramp speed to 0 over ~0.4s & IMU spike -12 m/s^2 for 0.3s
  if (prev.phase === 'COLLISION') {
    next.impactTimerSec = prev.impactTimerSec + dt;
    const impactMps = (prev.impactSpeedKmh ?? 0) / 3.6;
    const rampDecel = impactMps > 0 ? impactMps / 0.4 : 15;
    next.egoSpeedMps = Math.max(0, prev.egoSpeedMps - rampDecel * dt);
    const imuAx = next.impactTimerSec <= 0.3 ? -12.0 : next.egoSpeedMps > 0.05 ? -4.0 : 0;
    const safeGapM = 4.0 + 1.0 * next.egoSpeedMps;
    return {
      state: next,
      closingSpeedMps: 0,
      ttcSeconds: null,
      requiredDecelMps2: 0,
      safeGapM,
      imuAx,
      nearMiss: false,
      coachTransitioned: false,
    };
  }

  // 1. Progressive Brake / Acceleration / Mild Drag
  let imuAx = 0;
  if (input.brakeHeld) {
    next.brakeHoldSec = prev.brakeHoldSec + dt;
    const ramp = Math.min(1, next.brakeHoldSec / 1.2);
    const decel = 2.0 + 5.0 * ramp; // 2.0 -> 7.0 m/s^2
    next.egoSpeedMps = Math.max(0, prev.egoSpeedMps - decel * dt);
    imuAx = next.egoSpeedMps > 0.05 ? -decel : 0;
    if (prev.coachState !== 'BRAKE_HARD') {
      next.proactiveBraked = true;
    }
  } else {
    next.brakeHoldSec = 0;
    if (input.accelHeld) {
      next.egoSpeedMps = Math.min(cruiseMps, prev.egoSpeedMps + 2.8 * dt);
      imuAx = next.egoSpeedMps < cruiseMps - 0.05 ? 2.8 : 0;
    } else if (next.egoSpeedMps > 0 && next.egoSpeedMps < cruiseMps - 0.05) {
      // Mild engine drag (-0.4 m/s^2) when below cruise
      next.egoSpeedMps = Math.max(0, next.egoSpeedMps - 0.4 * dt);
      imuAx = next.egoSpeedMps > 0.05 ? -0.4 : 0;
    }
  }

  // 2. Update scenario obstacle motion & lateral merge
  const obs = next.obstacle;
  if (obs) {
    if (next.scenario === 'TWO_WHEELER_CUT_IN') {
      if (next.elapsedSec >= 2.0) {
        const mergeT = Math.min(1, (next.elapsedSec - 2.0) / 1.2);
        obs.lateralOffset = next.cutInSide * 0.95 * (1 - mergeT);
        obs.inLane = Math.abs(obs.lateralOffset) <= 0.45;
        if (next.phase === 'ACTIVE' || next.phase === 'CRUISE') {
          next.phase = 'ACTIVE';
        }
      }
      // If ego holds safe gap behind scooter for ~5s, scooter accelerates away to 32 km/h
      const safeGapCheck = 4.0 + 1.0 * next.egoSpeedMps;
      if (
        obs.inLane &&
        next.gapM !== null &&
        next.gapM >= safeGapCheck &&
        next.egoSpeedMps <= obs.speedMps + 2.0 / 3.6
      ) {
        next.safeHoldSec = prev.safeHoldSec + dt;
      } else {
        next.safeHoldSec = Math.max(0, prev.safeHoldSec - dt * 0.5);
      }
      if (next.safeHoldSec >= 5.0) {
        obs.speedMps = Math.min(32 / 3.6, obs.speedMps + 3.0 * dt);
      }
    } else if (next.scenario === 'PEDESTRIAN_DUSK') {
      // Crosses laterally over ~5s (-0.95 -> +1.15) then clears ego corridor
      const walkT = Math.min(1, next.elapsedSec / 5.0);
      obs.lateralOffset = -0.95 + walkT * 2.1;
      obs.inLane = Math.abs(obs.lateralOffset) <= 0.45;
      if (obs.inLane && next.phase === 'CRUISE') {
        next.phase = 'ACTIVE';
      }
    } else if (next.scenario === 'DEFENSIVE_BRAKE') {
      // Lead car brakes from 40 km/h to 16 km/h over 2.0s then holds
      const brakeT = Math.min(1, next.elapsedSec / 2.0);
      obs.speedMps = (40 - 24 * brakeT) / 3.6;
      obs.inLane = true;
    }
  }

  // 3. Gap Integration (strictly physics: gapM -= (ego - obs) * dt, NO artificial floor!)
  let closingSpeedMps = 0;
  if (obs && next.gapM !== null) {
    closingSpeedMps = next.egoSpeedMps - obs.speedMps;
    const activeClosing =
      obs.inLane ||
      (next.scenario === 'TWO_WHEELER_CUT_IN' && next.elapsedSec >= 2.0) ||
      next.scenario === 'PEDESTRIAN_DUSK';
    if (activeClosing) {
      next.gapM = Math.max(0, next.gapM - closingSpeedMps * dt);
    }
    if (obs.inLane) {
      next.minGapM = Math.min(prev.minGapM, next.gapM);
    }
  }

  const safeGapM = 4.0 + 1.0 * next.egoSpeedMps;
  const nearMiss = next.minGapM < 2.0;

  // 4. Contact / Collision Check
  if (obs && obs.inLane && next.gapM !== null && next.gapM <= 0.3 && closingSpeedMps > 0) {
    const impactKmh = Number((closingSpeedMps * 3.6).toFixed(1));
    const { severityLabel, penalty } = classifyCollisionPenalty(
      impactKmh,
      obs.type === 'PEDESTRIAN',
    );
    obs.tippedOver = obs.type === 'SCOOTER';
    obs.speedMps = 0;
    next.phase = 'COLLISION';
    next.coachState = 'COLLISION';
    next.impactSpeedKmh = impactKmh;
    next.impactTimerSec = 0;
    next.outcome = {
      kind: 'COLLISION',
      severityLabel,
      penalty,
      impactSpeedKmh: impactKmh,
      minGapM: Number(next.minGapM.toFixed(1)),
      proactive: next.proactiveBraked,
      tip: 'Brake earlier when START BRAKING appears to keep a safe buffer.',
    };
    return {
      state: next,
      closingSpeedMps,
      ttcSeconds: 0,
      requiredDecelMps2: 99,
      safeGapM,
      imuAx: -12.0,
      nearMiss: false,
      coachTransitioned: prev.coachState !== 'COLLISION',
    };
  }

  // 5. Derived TTC & Required Deceleration
  let ttcSeconds: number | null = null;
  let requiredDecelMps2 = 0;
  if (obs && obs.inLane && next.gapM !== null && closingSpeedMps > 0.1) {
    ttcSeconds = Number((next.gapM / closingSpeedMps).toFixed(2));
    requiredDecelMps2 = Number(
      ((closingSpeedMps * closingSpeedMps) / (2 * Math.max(next.gapM - 2.0, 0.1))).toFixed(2),
    );
  }

  // 6. Coach State & Safe Episode Completion
  let nextCoach: CoachState = 'CLEAR';

  if (obs && next.gapM !== null) {
    if (next.scenario === 'STALLED_VEHICLE' && next.egoSpeedMps <= 0.25 && next.gapM >= 0.3) {
      if (next.gapM >= 3.0) {
        next.phase = 'SAFE_STOP';
        nextCoach = 'OK_TO_GO';
        if (!next.outcome) {
          next.outcome = {
            kind: 'SAFE_STOP',
            severityLabel: 'Safe Stop (+0 Penalty)',
            penalty: 0,
            minGapM: Number(next.minGapM.toFixed(1)),
            proactive: next.proactiveBraked,
            tip: 'Stopped safely behind stalled vehicle — hazard reported to V2V Mesh.',
          };
        }
      } else if (!next.outcome) {
        next.phase = 'SAFE_STOP';
        nextCoach = 'OK_TO_GO';
        next.outcome = {
          kind: 'NEAR_MISS',
          severityLabel: 'Near-miss (-3)',
          penalty: -3,
          minGapM: Number(next.minGapM.toFixed(1)),
          proactive: next.proactiveBraked,
          tip: 'Stopped within < 2 m — start braking earlier for a wider safety buffer.',
        };
      }
    } else if (next.scenario === 'PEDESTRIAN_DUSK' && obs.lateralOffset > 0.45) {
      // Pedestrian cleared the ego lane
      next.phase = 'OK_TO_GO';
      nextCoach = 'OK_TO_GO';
      if (!next.outcome) {
        const isNm = next.minGapM < 2.0;
        next.outcome = isNm
          ? {
              kind: 'NEAR_MISS',
              severityLabel: 'Near-miss (-3)',
              penalty: -3,
              minGapM: Number(next.minGapM.toFixed(1)),
              proactive: next.proactiveBraked,
              tip: 'Pedestrian cleared, but minimum gap dropped below 2.0 m.',
            }
          : {
              kind: 'SAFE_RESPONSE',
              severityLabel: next.proactiveBraked
                ? 'Proactive braking — rewarded (+0)'
                : 'Safe response (+0)',
              penalty: 0,
              minGapM: Number(next.minGapM.toFixed(1)),
              proactive: next.proactiveBraked,
              tip: 'Controlled speed cleanly while pedestrian cleared the corridor.',
            };
      }
    } else if (!obs.inLane) {
      nextCoach = 'CLEAR';
    } else if (
      next.gapM >= safeGapM &&
      next.egoSpeedMps <= obs.speedMps + 2.0 / 3.6 &&
      obs.speedMps > 0.5
    ) {
      next.phase = 'OK_TO_GO';
      nextCoach = 'OK_TO_GO';
      if (!next.outcome && (next.proactiveBraked || next.elapsedSec >= 3.0)) {
        const isNm = next.minGapM < 2.0;
        next.outcome = isNm
          ? {
              kind: 'NEAR_MISS',
              severityLabel: 'Near-miss (-3)',
              penalty: -3,
              minGapM: Number(next.minGapM.toFixed(1)),
              proactive: next.proactiveBraked,
              tip: 'Matched speed safely, though gap briefly dipped below 2.0 m.',
            }
          : {
              kind: 'SAFE_RESPONSE',
              severityLabel: next.proactiveBraked
                ? 'Proactive braking — rewarded (+0)'
                : 'Safe response (+0)',
              penalty: 0,
              minGapM: Number(next.minGapM.toFixed(1)),
              proactive: next.proactiveBraked,
              tip: 'Matched traffic speed smoothly — no full stop needed.',
            };
      }
    } else if (requiredDecelMps2 > 6.0 || (ttcSeconds !== null && ttcSeconds <= 1.6)) {
      nextCoach = 'BRAKE_HARD';
    } else if (requiredDecelMps2 >= 3.0 || (ttcSeconds !== null && ttcSeconds <= 3.5)) {
      nextCoach = 'START_BRAKING';
    } else if (input.brakeHeld && requiredDecelMps2 < 1.5 && next.gapM < safeGapM) {
      nextCoach = 'EASE_OFF';
    } else if (requiredDecelMps2 >= 1.5) {
      nextCoach = 'PREPARE';
    } else if (ttcSeconds !== null && ttcSeconds <= 6.0) {
      nextCoach = 'PREPARE';
    } else {
      nextCoach = 'CLEAR';
    }
  }

  next.coachState = nextCoach;
  return {
    state: next,
    closingSpeedMps,
    ttcSeconds,
    requiredDecelMps2,
    safeGapM,
    imuAx,
    nearMiss,
    coachTransitioned: prev.coachState !== nextCoach,
  };
}
