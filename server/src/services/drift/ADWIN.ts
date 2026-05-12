export interface ADWINOptions {
  delta?: number;
  minWindowSize?: number;
}

export interface ADWINSnapshot {
  delta: number;
  minWindowSize: number;
  window: number[];
  total: number;
  driftDetected: boolean;
}

/**
 * Lightweight ADWIN-style adaptive window for bounded citation-rate streams.
 *
 * The implementation intentionally keeps the API tiny and serializable so it can
 * be reused in workers, Redis/KV state and server-side analytics without a
 * heavy dependency.
 */
export class ADWIN {
  private window: number[];
  private delta: number;
  private minWindowSize: number;
  private total: number;
  private driftDetected: boolean;

  constructor(options: ADWINOptions = {}, snapshot?: Partial<ADWINSnapshot>) {
    this.delta = options.delta ?? snapshot?.delta ?? 0.002;
    this.minWindowSize = options.minWindowSize ?? snapshot?.minWindowSize ?? 10;
    this.window = Array.isArray(snapshot?.window)
      ? snapshot!.window.filter((value) => Number.isFinite(value)).map((value) => Math.max(0, Math.min(1, value)))
      : [];
    this.total = typeof snapshot?.total === 'number'
      ? snapshot.total
      : this.window.reduce((sum, value) => sum + value, 0);
    this.driftDetected = Boolean(snapshot?.driftDetected);
  }

  update(value: number): boolean {
    if (typeof value !== 'number' || Number.isNaN(value)) {
      return false;
    }

    const clamped = Math.max(0, Math.min(1, value));
    this.window.push(clamped);
    this.total += clamped;

    this.driftDetected = this.detectDrift();
    return this.driftDetected;
  }

  private detectDrift(): boolean {
    if (this.window.length < this.minWindowSize * 2) {
      return false;
    }

    let driftDetected = false;

    for (let cut = this.minWindowSize; cut <= this.window.length - this.minWindowSize; cut++) {
      const left = this.window.slice(0, cut);
      const right = this.window.slice(cut);
      const meanLeft = left.reduce((sum, value) => sum + value, 0) / left.length;
      const meanRight = right.reduce((sum, value) => sum + value, 0) / right.length;
      const diff = Math.abs(meanLeft - meanRight);
      const m = Math.max(left.length, right.length);
      const epsilon = Math.sqrt((1 / (2 * m)) * Math.log(4 / this.delta));

      if (diff > epsilon) {
        this.window = this.window.slice(Math.floor(this.window.length / 2));
        this.total = this.window.reduce((sum, value) => sum + value, 0);
        driftDetected = true;
        break;
      }
    }

    return driftDetected;
  }

  getStats() {
    const windowSize = this.window.length;
    return {
      windowSize,
      mean: windowSize > 0 ? this.total / windowSize : 0,
      driftDetected: this.driftDetected,
      recentRates: [...this.window].slice(-20),
    };
  }

  toJSON(): ADWINSnapshot {
    return {
      delta: this.delta,
      minWindowSize: this.minWindowSize,
      window: [...this.window],
      total: this.total,
      driftDetected: this.driftDetected,
    };
  }

  static fromJSON(snapshot: Partial<ADWINSnapshot> | null | undefined): ADWIN {
    return new ADWIN({}, snapshot ?? undefined);
  }

  reset(): void {
    this.window = [];
    this.total = 0;
    this.driftDetected = false;
  }
}
