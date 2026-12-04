export class ExponentialSmoother {
  private value: number | null = null;

  update(sample: number, alpha: number): number {
    if (this.value === null) {
      this.value = sample;
      return sample;
    }
    this.value = alpha * sample + (1 - alpha) * this.value;
    return this.value;
  }

  reset(): void {
    this.value = null;
  }
}

/**
 * Asymmetric EMA smoother:
 * Reacts quickly (alphaReopen ~0.75) when value is increasing (eyes reopening),
 * and slightly slower (alphaClose ~0.40) when value is decreasing (eyes closing).
 */
export class AsymmetricSmoother {
  private value: number | null = null;

  update(sample: number, alphaReopen = 0.75, alphaClose = 0.4): number {
    if (this.value === null) {
      this.value = sample;
      return sample;
    }
    const alpha = sample > this.value ? alphaReopen : alphaClose;
    this.value = alpha * sample + (1 - alpha) * this.value;
    return this.value;
  }

  get current(): number | null {
    return this.value;
  }

  reset(): void {
    this.value = null;
  }
}

/**
 * Median-of-3 spike rejection filter (used in Spectacles mode on raw EAR).
 */
export class MedianOf3Filter {
  private buf: number[] = [];

  update(sample: number): number {
    this.buf.push(sample);
    if (this.buf.length > 3) {
      this.buf.shift();
    }
    if (this.buf.length < 3) return sample;
    const sorted = [...this.buf].sort((a, b) => a - b);
    return sorted[1]!;
  }

  reset(): void {
    this.buf = [];
  }
}

export class MovingAverageFilter {
  private buffer: number[] = [];

  update(sample: number, windowSize: number): number {
    this.buffer.push(sample);
    while (this.buffer.length > Math.max(1, windowSize)) {
      this.buffer.shift();
    }
    const sum = this.buffer.reduce((acc, v) => acc + v, 0);
    return sum / this.buffer.length;
  }

  reset(): void {
    this.buffer = [];
  }
}
