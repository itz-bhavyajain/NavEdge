import type { SuppressionBreakdown } from '../types/edge';
import { SUPPRESSION_LIMITS_SEC } from './thresholds';

export type SuppressionCause = keyof SuppressionBreakdown;

export interface SuppressedEventLog {
  cause: SuppressionCause;
  title: string;
  detail: string;
}

/**
 * Rate-limits suppression log emissions to at most 1 row per cause per 5 seconds,
 * preventing log spam while accurately counting every filtered false alarm.
 */
export class SuppressionLogger {
  private lastLoggedByCause = new Map<SuppressionCause, number>();

  shouldLog(cause: SuppressionCause, nowMs: number): boolean {
    const last = this.lastLoggedByCause.get(cause);
    if (last !== undefined && nowMs - last < SUPPRESSION_LIMITS_SEC.logRateLimitMs) {
      return false;
    }
    this.lastLoggedByCause.set(cause, nowMs);
    return true;
  }

  reset(): void {
    this.lastLoggedByCause.clear();
  }
}
