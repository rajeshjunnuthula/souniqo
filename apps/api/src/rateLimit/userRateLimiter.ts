import type { ThrottlerStorage } from '@nestjs/throttler';
import { ApiException } from '../common/apiException.js';
import { describeWait } from './appThrottlerGuard.js';
import { sharedKeyPrefix } from './sharedLimitKey.js';

export interface UserRateLimit {
  limit: number;
  /** Window length in milliseconds. */
  ttl: number;
}

const limiterName = 'searchPerUser';
/** No extra punishment: a person can search again as soon as the window allows it. */
const blockMs = 0;

/**
 * Counts searches per user, for every copy of the API together. The IP limiter runs before
 * login is checked, so it cannot see who the user is.
 */
export class UserRateLimiter {
  constructor(
    private readonly rule: UserRateLimit,
    private readonly storage: ThrottlerStorage,
    /** False only for automated tests (the same switch as the IP limits). */
    private readonly enabled: boolean = true,
  ) {}

  /** Counts one call, or throws 429 RATE_LIMITED if the user is over the limit. */
  async check(userId: string): Promise<void> {
    if (!this.enabled) {
      return;
    }
    const { isBlocked, timeToBlockExpire } = await this.storage.increment(
      `${sharedKeyPrefix}${limiterName}:${userId}`,
      this.rule.ttl,
      this.rule.limit,
      blockMs,
      limiterName,
    );
    if (isBlocked) {
      throw new ApiException(
        429,
        'RATE_LIMITED',
        `Too many searches. Try again in ${describeWait(Math.max(1, timeToBlockExpire))}.`,
      );
    }
  }
}
