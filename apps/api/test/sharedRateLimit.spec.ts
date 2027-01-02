import { ThrottlerStorageService } from '@nestjs/throttler';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rateLimits } from '../src/rateLimit/rateLimits.js';
import { sharedKeyPrefix } from '../src/rateLimit/sharedLimitKey.js';
import { SharedRateLimitStorage } from '../src/rateLimit/sharedRateLimitStorage.js';
import { UserRateLimiter } from '../src/rateLimit/userRateLimiter.js';
import { authRoutes } from './support/authRoutes.js';
import { connectTestRedis } from './support/catalogInfra.js';
import {
  createTestApp,
  resetAuthTables,
  type TestApp,
} from './support/testApp.js';
import { testWebOrigin } from './support/testEnv.js';

// A host can run several copies of the API. These tests run two against one real Redis.
let redis: Redis;
let first: TestApp;
let second: TestApp;

beforeAll(async () => {
  redis = connectTestRedis();
  // Each app closes the client it is given, so each gets its own.
  const start = () =>
    createTestApp(
      { RATE_LIMIT_ENABLED: 'true', TRUST_PROXY_HOPS: '1' },
      { redis: connectTestRedis() },
    );
  first = await start();
  second = await start();
});
beforeEach(async () => {
  await redis.flushdb();
  await resetAuthTables(first.prisma);
});
afterAll(async () => {
  await redis.flushdb();
  await redis.quit();
  await first.close();
  await second.close();
});

function login(app: TestApp, email: string, visitor: string) {
  return request(app.server)
    .post(authRoutes.login)
    .set('Origin', testWebOrigin)
    .set('X-Forwarded-For', visitor)
    .send({ email, password: 'wrong-password-123' });
}

/** Alternates between the two copies, like a host spreading the load. */
const copyFor = (attempt: number): TestApp =>
  attempt % 2 === 0 ? first : second;

describe('two copies of the API', () => {
  it('count login attempts from one address together', async () => {
    const visitor = '203.0.113.7';
    for (let attempt = 0; attempt < rateLimits.login.limit; attempt++) {
      const res = await login(
        copyFor(attempt),
        `a${attempt}@example.com`,
        visitor,
      );
      expect(res.status, `attempt ${attempt}`).toBe(401);
    }
    for (const app of [first, second]) {
      const blocked = await login(app, 'another@example.com', visitor);
      expect(blocked.status).toBe(429);
      const retryAfter = Number(blocked.headers['retry-after']);
      expect(retryAfter).toBeGreaterThanOrEqual(1);
      expect(retryAfter).toBeLessThanOrEqual(rateLimits.login.ttl / 1000);
    }
    expect(
      (await login(first, 'another@example.com', '203.0.113.8')).status,
    ).toBe(401);
  });

  it('count guesses at one account together, whatever the address', async () => {
    const victim = 'victim@example.com';
    for (let guess = 0; guess < rateLimits.loginPerEmail.limit; guess++) {
      await login(copyFor(guess), victim, `198.51.100.${guess + 1}`);
    }
    for (const app of [first, second]) {
      expect((await login(app, victim, '198.51.100.200')).status).toBe(429);
    }
  });

  it('count sign-ups together', async () => {
    const statuses = [];
    for (let attempt = 0; attempt <= rateLimits.register.limit; attempt++) {
      const res = await request(copyFor(attempt).server)
        .post(authRoutes.register)
        .set('Origin', testWebOrigin)
        .set('X-Forwarded-For', '192.0.2.50')
        .send({ displayName: 'R', email: 'not-an-email', password: 'x' });
      statuses.push(res.status);
    }
    expect(statuses.at(-2)).toBe(400);
    expect(statuses.at(-1)).toBe(429);
  });

  it('count each route on its own: too many logins do not stop a sign-up', async () => {
    const visitor = '192.0.2.77';
    for (let attempt = 0; attempt <= rateLimits.login.limit; attempt++) {
      await login(first, `b${attempt}@example.com`, visitor);
    }
    const signUp = await request(second.server)
      .post(authRoutes.register)
      .set('Origin', testWebOrigin)
      .set('X-Forwarded-For', visitor)
      .send({ displayName: 'R', email: 'not-an-email', password: 'x' });
    expect(signUp.status).toBe(400);
  });

  it('store no address and no email, and every counter expires', async () => {
    await login(first, 'private@example.com', '203.0.113.99');
    const keys = await redis.keys('*');
    expect(keys).toHaveLength(2); // per address and per account
    for (const key of keys) {
      expect(key).toMatch(new RegExp(`^${sharedKeyPrefix}[0-9a-f]{64}$`));
      expect(await redis.pttl(key)).toBeGreaterThan(0);
    }
  });
});

describe('the counter in Redis', () => {
  const copy = () =>
    new SharedRateLimitStorage({
      redis,
      local: new ThrottlerStorageService(),
      timeoutMs: 1000,
      now: () => Date.now(),
      log: { warn: () => undefined },
    });
  const key = `${sharedKeyPrefix}test`;

  it('starts again when the window is over', async () => {
    for (let call = 0; call < 2; call++) {
      await copy().increment(key, 200, 1, 0, 'default');
    }
    expect((await copy().increment(key, 200, 1, 0, 'default')).isBlocked).toBe(
      true,
    );
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect((await copy().increment(key, 200, 1, 0, 'default')).totalHits).toBe(
      1,
    );
  });

  it('blocks for the block time from the first call over the limit, and no longer', async () => {
    await copy().increment(key, 1000, 1, 60_000, 'default');
    await copy().increment(key, 1000, 1, 60_000, 'default');
    const afterBlock = await redis.pttl(key);
    expect(afterBlock).toBeGreaterThan(50_000);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await copy().increment(key, 1000, 1, 60_000, 'default');
    // Time passed, and the extra call did not put the clock back.
    expect(await redis.pttl(key)).toBeLessThan(afterBlock - 100);
  });

  it("counts one user's searches across copies", async () => {
    const rule = { limit: 2, ttl: 60_000 };
    await new UserRateLimiter(rule, copy()).check('user');
    await new UserRateLimiter(rule, copy()).check('user');
    await expect(
      new UserRateLimiter(rule, copy()).check('user'),
    ).rejects.toThrow('Too many searches.');
  });
});
