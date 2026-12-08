/** Sliding-window throughput estimate. */
export class SpeedMeter {
  private samples: { t: number; bytes: number }[] = []

  constructor(
    private readonly windowMs = 3000,
    private readonly now: () => number = Date.now
  ) {}

  add(bytes: number): void {
    const t = this.now()
    this.samples.push({ t, bytes })
    this.trim(t)
  }

  reset(): void {
    this.samples = []
  }

  bytesPerSecond(): number {
    const t = this.now()
    this.trim(t)
    const first = this.samples[0]
    if (!first) return 0
    const total = this.samples.reduce((n, s) => n + s.bytes, 0)
    const span = Math.max(t - first.t, 500) // avoid absurd spikes from a single sample
    return Math.round((total * 1000) / span)
  }

  /** ETA is only reported when the total is known and we have a stable, non-zero rate. */
  etaSeconds(remaining: number | null): number | null {
    if (remaining === null || remaining <= 0) return null
    const speed = this.bytesPerSecond()
    if (speed <= 0 || this.samples.length < 3) return null
    return Math.ceil(remaining / speed)
  }

  private trim(t: number): void {
    const cutoff = t - this.windowMs
    while (this.samples.length > 0 && this.samples[0]!.t < cutoff) this.samples.shift()
  }
}
