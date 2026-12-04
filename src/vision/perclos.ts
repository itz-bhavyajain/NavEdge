export interface PerclosSample {
  timestampMs: number;
  closed: boolean;
}

/**
 * Time-weighted rolling PERCLOS calculator.
 * Measures percentage of time eyes are closed over a rolling window (default 30s),
 * invariant to frame-rate fluctuations.
 */
export class PerclosWindow {
  private samples: PerclosSample[] = [];
  private readonly windowMs: number;

  constructor(windowMs = 30_000) {
    this.windowMs = windowMs;
  }

  push(timestampMs: number, closed: boolean): number {
    this.samples.push({ timestampMs, closed });
    const cutoff = timestampMs - this.windowMs;
    while (this.samples.length > 1 && this.samples[1]!.timestampMs <= cutoff) {
      this.samples.shift();
    }
    return this.compute(timestampMs);
  }

  compute(nowMs?: number): number {
    if (this.samples.length < 2) {
      return this.samples[0]?.closed ? 100 : 0;
    }

    const endMs = nowMs ?? this.samples[this.samples.length - 1]!.timestampMs;
    const windowStart = endMs - this.windowMs;

    let totalDuration = 0;
    let closedDuration = 0;

    for (let i = 0; i < this.samples.length - 1; i++) {
      const curr = this.samples[i]!;
      const next = this.samples[i + 1]!;
      const segStart = Math.max(curr.timestampMs, windowStart);
      const segEnd = Math.min(next.timestampMs, endMs);
      if (segEnd > segStart) {
        const dt = segEnd - segStart;
        totalDuration += dt;
        if (curr.closed) {
          closedDuration += dt;
        }
      }
    }

    if (totalDuration <= 0) return 0;
    return Math.min(100, Math.max(0, (closedDuration / totalDuration) * 100));
  }

  reset(): void {
    this.samples = [];
  }
}
