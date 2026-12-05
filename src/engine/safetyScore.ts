import type { AlertLevel, DriverState } from '../types/edge';

/**
 * Reward-only Safety Score logic:
 * - Starts at 96 (clamped 0–100)
 * - NEVER penalises defensive braking
 * - Deducts small amounts only for verified cabin alerts
 * - Slowly recovers while driverState === 'ALERT'
 */
export function getScoreDeltaForAlert(level: AlertLevel, isTest?: boolean): number {
  if (isTest) return 0;
  switch (level) {
    case 'CHIME':
      return -0.5;
    case 'VOICE':
      return -1.5;
    case 'URGENT':
      return -3.0;
  }
}

export function getAlertRecoveryDelta(driverState: DriverState, elapsedSec: number): number {
  if (driverState !== 'ALERT') return 0;
  // Recover +0.35 points per second (~1 pt every 2.8 s) while driving attentively
  return 0.35 * elapsedSec;
}
