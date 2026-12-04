import type { RoadScenarioId } from '../types/edge';

export interface ImuFilterInput {
  ttcSeconds: number | null;
  ttcThresholdSec: number;
  inEgoCorridorPct: number;
  yawRateDegPerSec: number;
  imuFilterEnabled: boolean;
}

export interface ImuFilterResult {
  shouldAlert: boolean;
  suppressed: boolean;
  reason: string;
}

/**
 * Evaluates whether a road detection should fire an alert or be suppressed
 * by the IMU ego-motion & lane-corridor filter.
 */
export function evaluateImuRoadFilter(input: ImuFilterInput): ImuFilterResult {
  const { ttcSeconds, ttcThresholdSec, inEgoCorridorPct, yawRateDegPerSec, imuFilterEnabled } =
    input;

  if (!imuFilterEnabled) {
    // Generic dashcam mode (no IMU/corridor gating): beeps on nearby side traffic too
    const genericTrigger = ttcSeconds !== null && ttcSeconds <= Math.max(3.2, ttcThresholdSec);
    return {
      shouldAlert: genericTrigger,
      suppressed: false,
      reason: genericTrigger ? 'Generic proximity trigger (IMU filter OFF)' : 'Clear',
    };
  }

  // IMU Ego-Motion & Corridor Filter ON:
  if (Math.abs(yawRateDegPerSec) > 12) {
    return {
      shouldAlert: false,
      suppressed: ttcSeconds !== null && ttcSeconds <= 3.5,
      reason: `IMU ego-turning sweep suppressed (|yawRate| ${Math.abs(yawRateDegPerSec).toFixed(1)}°/s > 12°/s)`,
    };
  }

  if (inEgoCorridorPct < 25) {
    return {
      shouldAlert: false,
      suppressed: ttcSeconds !== null && ttcSeconds <= 3.5,
      reason: `IMU / Corridor filter: safe parallel pass (${inEgoCorridorPct}% corridor)`,
    };
  }

  if (ttcSeconds === null || ttcSeconds > 2.8) {
    return {
      shouldAlert: false,
      suppressed: false,
      reason: 'Safe following distance (TTC > 2.8 s)',
    };
  }

  if (ttcSeconds <= ttcThresholdSec) {
    return {
      shouldAlert: true,
      suppressed: false,
      reason: `Verified ego-corridor hazard (TTC ${ttcSeconds.toFixed(1)} s)`,
    };
  }

  return {
    shouldAlert: false,
    suppressed: false,
    reason: 'Tracking in corridor',
  };
}

export function simulateImuStep(
  scenario: RoadScenarioId,
  speedKmh: number,
  tSec: number,
): { ax: number; ay: number; az: number; yawRate: number } {
  const roadNoise = Math.sin(tSec * 7.3) * 0.18;
  if (scenario === 'DEFENSIVE_BRAKE') {
    return { ax: -6.2, ay: 0.2, az: 9.81 + roadNoise, yawRate: 1.1 };
  }
  if (scenario === 'SAFE_PARALLEL_PASS') {
    // Gentle curve or steady parallel pass
    return { ax: 0.1, ay: 1.4, az: 9.81 + roadNoise, yawRate: Math.sin(tSec * 1.5) * 3.5 };
  }
  const cruiseJitter = speedKmh > 0 ? Math.sin(tSec * 2.1) * 0.35 : 0;
  return {
    ax: cruiseJitter,
    ay: Math.cos(tSec * 1.7) * 0.2,
    az: 9.81 + roadNoise,
    yawRate: Math.sin(tSec * 1.1) * 2.4,
  };
}
