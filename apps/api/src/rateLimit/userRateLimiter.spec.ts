import { describe, expect, it } from 'vitest';
import { ApiException } from '../common/apiException.js';
import { UserRateLimiter } from './userRateLimiter.js';

const rule = { limit: 3, ttl: 60_000 };

function setup() {
  const clock = { now: 1_000_000 };
  return { clock, limiter: new UserRateLimiter(rule, () => clock.now) };
}

function overLimitError(run: () => void): ApiException {
  try {
    run();
  } catch (error) {
    if (error instanceof ApiException) {
      return error;
    }
  }
  throw new Error('Expected an ApiException');
}

describe('UserRateLimiter', () => {
  it('allows up to the limit, then answers 429 RATE_LIMITED', () => {
    const { limiter } = setup();
    for (let call = 0; call < rule.limit; call++) {
      limiter.check('a');
    }
    const error = overLimitError(() => {
      limiter.check('a');
    });
    expect(error.getStatus()).toBe(429);
    expect(error.code).toBe('RATE_LIMITED');
    expect(error.message).toBe('Too many searches. Try again in 60 seconds.');
  });

  it('never limits when turned off (automated tests only)', () => {
    const limiter = new UserRateLimiter(rule, () => 0, false);
    for (let call = 0; call < rule.limit * 5; call++) {
      limiter.check('a');
    }
  });

  it('counts each user separately', () => {
    const { limiter } = setup();
    for (let call = 0; call < rule.limit; call++) {
      limiter.check('a');
    }
    expect(() => {
      limiter.check('b');
    }).not.toThrow();
  });

  it('says how long is left, and starts a new window when it is over', () => {
    const { clock, limiter } = setup();
    for (let call = 0; call < rule.limit; call++) {
      limiter.check('a');
    }
    clock.now += 45_000;
    expect(
      overLimitError(() => {
        limiter.check('a');
      }).message,
    ).toBe('Too many searches. Try again in 15 seconds.');
    clock.now += 15_000;
    expect(() => {
      limiter.check('a');
    }).not.toThrow();
  });

  it('still counts correctly after many users have come and gone', () => {
    const { clock, limiter } = setup();
    for (let user = 0; user < 5000; user++) {
      limiter.check(`user${user}`);
    }
    clock.now += rule.ttl;
    limiter.check('fresh');
    // The old window is over, so an old user starts again from zero.
    for (let call = 0; call < rule.limit; call++) {
      limiter.check('user0');
    }
    expect(() => {
      limiter.check('user0');
    }).toThrow();
  });
});
