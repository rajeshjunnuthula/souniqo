import { ProviderUnavailableError } from './musicProviderErrors.js';

export interface RequestPacerSettings {
  maxRequestsPerSecond: number;
  /** Longest we will make a request wait for its turn. Beyond that it is refused. */
  maxWaitMs: number;
}

const millisecondsPerSecond = 1000;

/**
 * Spaces requests evenly so we stay under the provider's per-second limit without bursts.
 * Each request reserves the next free slot; if that slot is too far away, it is refused
 * instead of piling up an unbounded queue.
 */
export class RequestPacer {
  private nextSlotAt = 0;
  private readonly intervalMs: number;

  constructor(
    private readonly settings: RequestPacerSettings,
    private readonly now: () => number,
    private readonly sleep: (ms: number) => Promise<void>,
  ) {
    this.intervalMs = millisecondsPerSecond / settings.maxRequestsPerSecond;
  }

  async acquire(): Promise<void> {
    const now = this.now();
    const slot = Math.max(now, this.nextSlotAt);
    const waitMs = slot - now;
    if (waitMs > this.settings.maxWaitMs) {
      throw new ProviderUnavailableError('Too many music requests at once.');
    }
    this.nextSlotAt = slot + this.intervalMs;
    if (waitMs > 0) {
      await this.sleep(waitMs);
    }
  }
}
