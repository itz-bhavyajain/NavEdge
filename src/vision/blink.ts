export interface BlinkStats {
  totalBlinks: number;
  blinksPerMin: number;
  justCompletedBlink: boolean;
  lastBlinkDurationMs: number | null;
}

/**
 * Detects natural blinks (eye closures lasting 100 ms to 400 ms)
 * and computes rolling blinks-per-minute over a 60s window.
 */
export class BlinkTracker {
  private closedStartMs: number | null = null;
  private totalBlinks = 0;
  private blinkTimestamps: number[] = [];
  private readonly minBlinkMs: number;
  private readonly maxBlinkMs: number;

  constructor(minBlinkMs = 80, maxBlinkMs = 400) {
    this.minBlinkMs = minBlinkMs;
    this.maxBlinkMs = maxBlinkMs;
  }

  update(eyeClosed: boolean, timestampMs: number): BlinkStats {
    const cutoff = timestampMs - 60_000;
    while (this.blinkTimestamps.length > 0 && this.blinkTimestamps[0]! < cutoff) {
      this.blinkTimestamps.shift();
    }

    let justCompletedBlink = false;
    let lastBlinkDurationMs: number | null = null;

    if (eyeClosed) {
      if (this.closedStartMs === null) {
        this.closedStartMs = timestampMs;
      }
    } else if (this.closedStartMs !== null) {
      const duration = timestampMs - this.closedStartMs;
      this.closedStartMs = null;
      if (duration >= this.minBlinkMs && duration <= this.maxBlinkMs) {
        this.totalBlinks += 1;
        this.blinkTimestamps.push(timestampMs);
        justCompletedBlink = true;
        lastBlinkDurationMs = duration;
      }
    }

    return {
      totalBlinks: this.totalBlinks,
      blinksPerMin: this.blinkTimestamps.length,
      justCompletedBlink,
      lastBlinkDurationMs,
    };
  }

  reset(): void {
    this.closedStartMs = null;
    this.totalBlinks = 0;
    this.blinkTimestamps = [];
  }
}
