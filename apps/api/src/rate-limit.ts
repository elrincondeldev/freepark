import { setTimeout as sleep } from 'node:timers/promises'

export interface Limiter { take(signal?: AbortSignal): Promise<void> }

/**
 * Process-wide token bucket: at most `ratePerSecond` grants per second on average, bursts up to
 * `max(1, ratePerSecond)`. Waiters are served in arrival order.
 */
export class TokenBucket implements Limiter {
  private tokens: number
  private last: number
  private queue: Promise<void> = Promise.resolve()
  private readonly capacity: number
  constructor(private readonly ratePerSecond: number, private readonly clock: () => number = () => performance.now(), private readonly wait: (ms: number, signal?: AbortSignal) => Promise<unknown> = (ms, signal) => sleep(ms, undefined, signal ? { signal } : undefined)) {
    this.capacity = Math.max(1, ratePerSecond); this.tokens = this.capacity; this.last = clock()
  }
  take(signal?: AbortSignal): Promise<void> {
    const turn = this.queue.then(() => this.acquire(signal))
    this.queue = turn.catch(() => {})
    return turn
  }
  private async acquire(signal?: AbortSignal): Promise<void> {
    for (;;) {
      signal?.throwIfAborted()
      const now = this.clock()
      this.tokens = Math.min(this.capacity, this.tokens + (now - this.last) / 1000 * this.ratePerSecond); this.last = now
      if (this.tokens >= 1) { this.tokens -= 1; return }
      await this.wait(Math.ceil((1 - this.tokens) / this.ratePerSecond * 1000), signal)
    }
  }
}
