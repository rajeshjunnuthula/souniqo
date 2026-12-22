import { ApiException } from '../common/apiException.js';
import { describeWait } from './appThrottlerGuard.js';

export interface UserRateLimit {
  limit: number;
  /** Window length in milliseconds. */
  ttl: number;
}

interface Window {
  startedAt: number;
  count: number;
}

/** Above this many users in memory, finished windows are swept out. */
const sweepAbove = 5000;

/**
 * Counts calls per user in fixed windows, in memory (right for one API process, like the IP
 * limits). The IP limiter runs before login is checked, so it cannot see who the user is.
 */
export class UserRateLimiter {
  private readonly windows = new Map<string, Window>();

  constructor(
    private readonly rule: UserRateLimit,
    private readonly now: () => number,
    /** False only for automated tests (the same switch as the IP limits). */
    private readonly enabled: boolean = true,
  ) {}

  /** Counts one call, or throws 429 RATE_LIMITED if the user is over the limit. */
  check(userId: string): void {
    if (!this.enabled) {
      return;
    }
    const now = this.now();
    const current = this.windows.get(userId);
    if (current === undefined || now - current.startedAt >= this.rule.ttl) {
      this.sweep(now);
      this.windows.set(userId, { startedAt: now, count: 1 });
      return;
    }
    if (current.count >= this.rule.limit) {
      const seconds = Math.max(
        1,
        Math.ceil((current.startedAt + this.rule.ttl - now) / 1000),
      );
      throw new ApiException(
        429,
        'RATE_LIMITED',
        `Too many searches. Try again in ${describeWait(seconds)}.`,
      );
    }
    current.count += 1;
  }

  private sweep(now: number): void {
    if (this.windows.size < sweepAbove) {
      return;
    }
    for (const [userId, window] of this.windows) {
      if (now - window.startedAt >= this.rule.ttl) {
        this.windows.delete(userId);
      }
    }
  }
}
