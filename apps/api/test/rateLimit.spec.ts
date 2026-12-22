import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiErrorResponseSchema } from '@souniqo/contracts';
import { PasswordService } from '../src/auth/passwordService.js';
import { rateLimits } from '../src/rateLimit/rateLimits.js';
import {
  createTestApp,
  resetAuthTables,
  type TestApp,
} from './support/testApp.js';
import { testWebOrigin } from './support/testEnv.js';
import { authRoutes } from './support/authRoutes.js';

const password = 'correct-horse-battery-staple';

// A fresh app per test: the limiter's counters live in memory, so every test starts at zero.
let ctx: TestApp | undefined;
afterEach(async () => {
  if (ctx) {
    await resetAuthTables(ctx.prisma);
    await ctx.close();
    ctx = undefined;
  }
});

async function start(overrides: Record<string, string> = {}): Promise<TestApp> {
  ctx = await createTestApp({ RATE_LIMIT_ENABLED: 'true', ...overrides });
  await resetAuthTables(ctx.prisma);
  return ctx;
}

function login(app: TestApp, body: object, forwardedFor?: string) {
  let req = request(app.server)
    .post(authRoutes.login)
    .set('Origin', testWebOrigin);
  if (forwardedFor !== undefined) {
    req = req.set('X-Forwarded-For', forwardedFor);
  }
  return req.send(body);
}

const wrongLogin = {
  email: 'nobody@example.com',
  password: 'wrong-password-123',
};
const statusesOf = (results: { status: number }[]) =>
  results.map((res) => res.status);

describe('login limit (per IP)', () => {
  it(`allows ${rateLimits.login.limit} attempts a minute, then answers 429 RATE_LIMITED`, async () => {
    const app = await start();
    for (let attempt = 1; attempt <= rateLimits.login.limit; attempt++) {
      expect((await login(app, wrongLogin)).status, `attempt ${attempt}`).toBe(
        401,
      );
    }
    const blocked = await login(app, wrongLogin);
    expect(blocked.status).toBe(429);
    const error = apiErrorResponseSchema.parse(blocked.body).error;
    expect(error.code).toBe('RATE_LIMITED');
    expect(error.message).toMatch(
      /^Too many attempts\. Try again in \d+ (seconds|minutes)\.$/,
    );
    expect(error.requestId).toBe(blocked.headers['x-request-id']);
  });

  it('sends a standard Retry-After header (whole seconds, within the window)', async () => {
    const app = await start();
    for (let attempt = 0; attempt <= rateLimits.login.limit; attempt++) {
      await login(app, wrongLogin);
    }
    const blocked = await login(app, wrongLogin);
    const retryAfter = Number(blocked.headers['retry-after']);
    expect(Number.isInteger(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(rateLimits.login.ttl / 1000);
  });

  it('keeps blocking even a correct password while the limit is hit', async () => {
    const app = await start();
    await request(app.server)
      .post(authRoutes.register)
      .set('Origin', testWebOrigin)
      .send({ displayName: 'R', email: 'real@example.com', password });
    for (let attempt = 0; attempt < rateLimits.login.limit; attempt++) {
      await login(app, wrongLogin);
    }
    expect(
      (await login(app, { email: 'real@example.com', password })).status,
    ).toBe(429);
  });

  it('turns blocked attempts away before any password hashing happens', async () => {
    const app = await start();
    const passwords = app.app.get(PasswordService, { strict: false });
    const verify = vi.spyOn(passwords, 'verify');
    const dummy = vi.spyOn(passwords, 'verifyAgainstDummy');
    for (let attempt = 0; attempt < rateLimits.login.limit; attempt++) {
      await login(app, wrongLogin);
    }
    const hashingBefore = verify.mock.calls.length + dummy.mock.calls.length;
    for (let attempt = 0; attempt < 20; attempt++) {
      expect((await login(app, wrongLogin)).status).toBe(429);
    }
    expect(verify.mock.calls.length + dummy.mock.calls.length).toBe(
      hashingBefore,
    );
    verify.mockRestore();
    dummy.mockRestore();
  });

  it('does not slow down people who never hit the limit', async () => {
    const app = await start();
    await request(app.server)
      .post(authRoutes.register)
      .set('Origin', testWebOrigin)
      .send({ displayName: 'R', email: 'quick@example.com', password });
    for (let attempt = 0; attempt < 5; attempt++) {
      expect(
        (await login(app, { email: 'quick@example.com', password })).status,
      ).toBe(200);
    }
  });
});

describe('which address is counted', () => {
  it('ignores X-Forwarded-For when no proxy is trusted, so it cannot be spoofed to dodge the limit', async () => {
    const app = await start({ TRUST_PROXY_HOPS: '0' });
    const results = [];
    for (let attempt = 0; attempt <= rateLimits.login.limit; attempt++) {
      // A different account each time (so the per-account limit cannot be what blocks us)
      // and a "new" claimed address each time. Only the real connection address counts.
      results.push(
        await login(
          app,
          {
            email: `spoof${attempt}@example.com`,
            password: 'wrong-password-123',
          },
          `203.0.113.${attempt + 1}`,
        ),
      );
    }
    expect(
      statusesOf(results)
        .slice(0, rateLimits.login.limit)
        .every((status) => status === 401),
    ).toBe(true);
    expect(statusesOf(results).at(-1)).toBe(429);
  });

  it('counts visitors separately when one trusted proxy reports their real addresses', async () => {
    const app = await start({ TRUST_PROXY_HOPS: '1' });
    const attemptBy = (visitor: string, n: number) =>
      login(
        app,
        {
          email: `${visitor.replaceAll('.', '-')}-${n}@example.com`,
          password: 'wrong-password-123',
        },
        visitor,
      );
    for (let n = 0; n < rateLimits.login.limit; n++) {
      expect((await attemptBy('203.0.113.7', n)).status).toBe(401);
    }
    expect((await attemptBy('203.0.113.7', 99)).status).toBe(429); // that visitor is blocked...
    expect((await attemptBy('198.51.100.9', 0)).status).toBe(401); // ...a different visitor is not
  });
});

describe('login limit (per account)', () => {
  it('stops one account being guessed at from many addresses', async () => {
    const app = await start({ TRUST_PROXY_HOPS: '1' });
    const target = {
      email: 'victim@example.com',
      password: 'guess-guess-guess',
    };
    // Each guess comes from a different address, so the per-IP limit never triggers.
    for (let guess = 1; guess <= rateLimits.loginPerEmail.limit; guess++) {
      expect(
        (await login(app, target, `198.51.100.${guess}`)).status,
        `guess ${guess}`,
      ).toBe(401);
    }
    const blocked = await login(app, target, '198.51.100.200');
    expect(blocked.status).toBe(429);
    expect(apiErrorResponseSchema.parse(blocked.body).error.code).toBe(
      'RATE_LIMITED',
    );
    expect(Number(blocked.headers['retry-after'])).toBeLessThanOrEqual(
      rateLimits.loginPerEmail.ttl / 1000,
    );
  });

  it('treats letter case and padding of the email as the same account', async () => {
    const app = await start({ TRUST_PROXY_HOPS: '1' });
    const variants = [
      'victim@example.com',
      'VICTIM@example.com',
      '  Victim@Example.com ',
    ];
    for (let guess = 0; guess < rateLimits.loginPerEmail.limit; guess++) {
      await login(
        app,
        { email: variants[guess % 3], password: 'guess-guess-guess' },
        `198.51.100.${guess + 1}`,
      );
    }
    expect(
      (
        await login(
          app,
          { email: 'victim@example.com', password: 'x' },
          '198.51.100.250',
        )
      ).status,
    ).toBe(429);
  });

  it('does not affect other accounts', async () => {
    const app = await start({ TRUST_PROXY_HOPS: '1' });
    for (let guess = 1; guess <= rateLimits.loginPerEmail.limit + 1; guess++) {
      await login(
        app,
        { email: 'victim@example.com', password: 'guess-guess-guess' },
        `198.51.100.${guess}`,
      );
    }
    expect(
      (
        await login(
          app,
          { email: 'someone-else@example.com', password: 'whatever-123' },
          '198.51.100.99',
        )
      ).status,
    ).toBe(401);
  });

  it('does not count other routes against an account', async () => {
    const app = await start({ TRUST_PROXY_HOPS: '1' });
    for (
      let attempt = 1;
      attempt <= rateLimits.loginPerEmail.limit + 2;
      attempt++
    ) {
      await request(app.server)
        .post(authRoutes.register)
        .set('Origin', testWebOrigin)
        .set('X-Forwarded-For', `192.0.2.${attempt}`)
        .send({
          displayName: 'R',
          email: 'victim@example.com',
          password: 'short',
        }); // 400: invalid, but it is a request with that email
    }
    expect(
      (
        await login(
          app,
          { email: 'victim@example.com', password: 'x' },
          '198.51.100.1',
        )
      ).status,
    ).toBe(401);
  });
});

describe('other limits', () => {
  it(`limits sign-ups to ${rateLimits.register.limit} per ${rateLimits.register.ttl / 60_000} minutes per IP`, async () => {
    const app = await start();
    const results = [];
    for (let attempt = 1; attempt <= rateLimits.register.limit + 1; attempt++) {
      results.push(
        await request(app.server)
          .post(authRoutes.register)
          .set('Origin', testWebOrigin)
          .send({
            displayName: 'R',
            email: `person${attempt}@example.com`,
            password,
          }),
      );
    }
    expect(statusesOf(results)).toEqual([
      ...Array<number>(rateLimits.register.limit).fill(201),
      429,
    ]);
  });

  it(`limits refresh attempts to ${rateLimits.refresh.limit} a minute per IP`, async () => {
    const app = await start();
    const results = [];
    for (let attempt = 0; attempt <= rateLimits.refresh.limit; attempt++) {
      results.push(
        await request(app.server)
          .post(authRoutes.refresh)
          .set('Origin', testWebOrigin),
      );
    }
    expect(
      statusesOf(results)
        .slice(0, rateLimits.refresh.limit)
        .every((status) => status === 401),
    ).toBe(true);
    expect(statusesOf(results).at(-1)).toBe(429);
  });

  it(`has a general limit of ${rateLimits.general.limit} a minute for everything else`, async () => {
    const app = await start();
    const results = [];
    for (let attempt = 0; attempt <= rateLimits.general.limit; attempt++) {
      results.push(await request(app.server).get(authRoutes.me));
    }
    expect(
      statusesOf(results)
        .slice(0, rateLimits.general.limit)
        .every((status) => status === 401),
    ).toBe(true);
    expect(statusesOf(results).at(-1)).toBe(429);
  });

  it('never limits the health checks (monitors poll them constantly)', async () => {
    const app = await start();
    for (let attempt = 0; attempt < rateLimits.general.limit + 30; attempt++) {
      expect((await request(app.server).get('/health/live')).status).toBe(200);
    }
  });

  it('answers requests from other websites with 403 before they count against anyone', async () => {
    const app = await start();
    for (let attempt = 0; attempt < rateLimits.login.limit + 5; attempt++) {
      const res = await request(app.server)
        .post(authRoutes.login)
        .set('Origin', 'https://evil.example')
        .send(wrongLogin);
      expect(res.status).toBe(403);
    }
    expect((await login(app, wrongLogin)).status).toBe(401); // still has its full quota
  });
});
