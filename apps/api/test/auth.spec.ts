import { createHash } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { UserStatus } from '@souniqo/database';
import { apiErrorResponseSchema, userResponseSchema } from '@souniqo/contracts';
import request from 'supertest';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { PasswordService } from '../src/auth/passwordService.js';
import { CookieJar, cookieAttributes } from './support/cookieJar.js';
import { defined } from './support/defined.js';
import { forgeAccessToken } from './support/forgeToken.js';
import {
  createTestApp,
  resetAuthTables,
  type TestApp,
} from './support/testApp.js';
import { testWebOrigin } from './support/testEnv.js';
import { authRoutes, devCookieNames } from './support/authRoutes.js';

const password = 'correct-horse-battery-staple';
const dayMs = 24 * 60 * 60 * 1000;

let ctx: TestApp;

beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});
beforeEach(async () => {
  await resetAuthTables(ctx.prisma);
});

/** POST as our website would: with the right Origin and the cookies a browser would send. */
function post(
  path: string,
  body?: object,
  jar?: CookieJar,
  origin: string | null = testWebOrigin,
) {
  let req = request(ctx.server).post(path);
  if (origin !== null) {
    req = req.set('Origin', origin);
  }
  const cookies = jar?.header(path);
  if (cookies !== undefined && cookies !== '') {
    req = req.set('Cookie', cookies);
  }
  return body === undefined ? req : req.send(body);
}

function get(path: string, jar?: CookieJar) {
  const req = request(ctx.server).get(path);
  const cookies = jar?.header(path);
  return cookies !== undefined && cookies !== ''
    ? req.set('Cookie', cookies)
    : req;
}

async function register(email = 'rajesh@example.com', extra: object = {}) {
  const jar = new CookieJar();
  const res = await post(authRoutes.register, {
    displayName: 'Rajesh',
    email,
    password,
    ...extra,
  });
  jar.update(res);
  return { res, jar };
}

async function login(email = 'rajesh@example.com', pw = password) {
  const jar = new CookieJar();
  const res = await post(authRoutes.login, { email, password: pw });
  jar.update(res);
  return { res, jar };
}

const errorOf = (res: { body: unknown }) =>
  apiErrorResponseSchema.parse(res.body).error;
const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

describe('POST /v1/auth/register', () => {
  it('creates the account, logs the user in and answers with the documented envelope', async () => {
    const { res, jar } = await register();
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const body = userResponseSchema.parse(res.body);
    expect(body.data.user).toMatchObject({
      email: 'rajesh@example.com',
      displayName: 'Rajesh',
    });
    expect(body.meta.requestId).toBe(res.headers['x-request-id']);
    expect(jar.names()).toEqual([
      devCookieNames.access,
      devCookieNames.refresh,
    ]);
    expect(await ctx.prisma.user.count()).toBe(1);
  });

  it('never leaks the password or its hash in the response', async () => {
    const { res } = await register();
    const text = JSON.stringify(res.body) + JSON.stringify(res.headers);
    expect(text).not.toContain(password);
    expect(text).not.toContain('passwordHash');
    expect(text).not.toContain('$argon2');
  });

  it('sets the access cookie: HttpOnly, SameSite=Lax, whole site, as long as the login lasts', async () => {
    const { res } = await register();
    const attributes = cookieAttributes(res, devCookieNames.access);
    expect(attributes).toEqual(
      expect.arrayContaining([
        'httponly',
        'samesite=lax',
        'path=/',
        `max-age=${30 * 24 * 60 * 60}`,
      ]),
    );
    expect(attributes).not.toContain('secure'); // plain-HTTP development
  });

  it('sets the refresh cookie: HttpOnly, SameSite=Strict, auth endpoints only, 30 days', async () => {
    const { res } = await register();
    const attributes = cookieAttributes(res, devCookieNames.refresh);
    expect(attributes).toEqual(
      expect.arrayContaining([
        'httponly',
        'samesite=strict',
        'path=/v1/auth',
        `max-age=${30 * 24 * 60 * 60}`,
      ]),
    );
  });

  it('stores only a hash of the password and of the refresh token', async () => {
    const { jar } = await register();
    const user = await ctx.prisma.user.findFirstOrThrow();
    expect(user.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(user.passwordHash).not.toContain(password);
    const session = await ctx.prisma.userSession.findFirstOrThrow();
    const refreshCookie = defined(jar.get(devCookieNames.refresh));
    expect(session.refreshTokenHash).toBe(sha256(refreshCookie));
    expect(session.refreshTokenHash).not.toBe(refreshCookie);
    expect(session.userId).toBe(user.id);
  });

  it('gives the session a 30-day expiry and records the browser (cut to 255 characters)', async () => {
    const res = await post(authRoutes.register, {
      displayName: 'R',
      email: 'ua@example.com',
      password,
    }).set('User-Agent', 'x'.repeat(400));
    expect(res.status).toBe(201);
    const session = await ctx.prisma.userSession.findFirstOrThrow();
    expect(session.userAgent).toHaveLength(255);
    expect(
      Math.abs(session.expiresAt.getTime() - (Date.now() + 30 * dayMs)),
    ).toBeLessThan(60_000);
  });

  it('refuses a second account with the same email, in any letter case or padding', async () => {
    await register('rajesh@example.com');
    for (const email of [
      'rajesh@example.com',
      'RAJESH@EXAMPLE.COM',
      '  Rajesh@Example.com  ',
    ]) {
      const { res } = await register(email);
      expect(res.status, email).toBe(409);
      expect(errorOf(res)).toMatchObject({
        code: 'EMAIL_TAKEN',
        message: 'An account with this email already exists.',
      });
    }
    expect(await ctx.prisma.user.count()).toBe(1);
  });

  it('lets exactly one of several simultaneous sign-ups with the same email win', async () => {
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        post(authRoutes.register, {
          displayName: 'Race',
          email: 'race@example.com',
          password,
        }),
      ),
    );
    const statuses = results.map((res) => res.status).sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409, 409, 409, 409, 409]);
    expect(await ctx.prisma.user.count()).toBe(1);
  });

  it('answers 400 VALIDATION_ERROR with field names, and never echoes what was typed', async () => {
    const res = await post(authRoutes.register, {
      displayName: '',
      email: 'nope',
      password: 'short-pw',
    });
    expect(res.status).toBe(400);
    const error = errorOf(res);
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.details?.map((detail) => detail.field).sort()).toEqual([
      'displayName',
      'email',
      'password',
    ]);
    expect(JSON.stringify(res.body)).not.toContain('short-pw');
    expect(await ctx.prisma.user.count()).toBe(0);
  });

  it('refuses a 129-character password before hashing it', async () => {
    const passwords = ctx.app.get(PasswordService, { strict: false });
    const spy = vi.spyOn(passwords, 'hash');
    const res = await post(authRoutes.register, {
      displayName: 'R',
      email: 'long@example.com',
      password: 'x'.repeat(129),
    });
    expect(res.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('ignores fields a client should not control (no mass assignment)', async () => {
    const { res } = await register('mass@example.com', {
      status: 'disabled',
      id: '00000000-0000-7000-8000-000000000000',
    });
    expect(res.status).toBe(201);
    const user = await ctx.prisma.user.findFirstOrThrow();
    expect(user.status).toBe(UserStatus.active);
    expect(user.id).not.toBe('00000000-0000-7000-8000-000000000000');
  });

  it('answers 400 for a missing or malformed body', async () => {
    expect((await post(authRoutes.register)).status).toBe(400);
    const malformed = await post(authRoutes.register)
      .set('Content-Type', 'application/json')
      .send('{not json');
    expect(malformed.status).toBe(400);
    expect(errorOf(malformed).code).toBe('VALIDATION_ERROR');
  });

  it('answers 413 for an oversized body', async () => {
    const res = await post(authRoutes.register, {
      displayName: 'x'.repeat(200_000),
      email: 'a@b.co',
      password,
    });
    expect(res.status).toBe(413);
    expect(errorOf(res).code).toBe('PAYLOAD_TOO_LARGE');
  });
});

describe('POST /v1/auth/login', () => {
  beforeEach(async () => {
    await register();
  });

  it('logs in and the new cookies work for GET /v1/me', async () => {
    const { res, jar } = await login();
    expect(res.status).toBe(200);
    const me = await get(authRoutes.me, jar);
    expect(me.status).toBe(200);
    expect(userResponseSchema.parse(me.body).data.user.email).toBe(
      'rajesh@example.com',
    );
  });

  it('ignores letter case and padding of the email', async () => {
    expect((await login('  RAJESH@Example.COM ')).res.status).toBe(200);
  });

  it('answers a wrong password and an unknown email in exactly the same way', async () => {
    const wrongPassword = (
      await login('rajesh@example.com', 'wrong-password-1234')
    ).res;
    const unknownEmail = (await login('nobody@example.com', password)).res;
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    const strip = (res: { body: { error: Record<string, unknown> } }) => ({
      ...res.body.error,
      requestId: undefined,
    });
    expect(strip(unknownEmail)).toEqual(strip(wrongPassword));
    expect(errorOf(wrongPassword)).toMatchObject({
      code: 'INVALID_CREDENTIALS',
      message: 'Email or password is incorrect.',
    });
  });

  it('does exactly one Argon2 verification whether or not the email exists', async () => {
    const passwords = ctx.app.get(PasswordService, { strict: false });
    const dummy = vi.spyOn(passwords, 'verifyAgainstDummy');
    const verify = vi.spyOn(passwords, 'verify');

    // Unknown email: the dummy check runs, and it performs the one verification.
    await login('nobody@example.com');
    expect(dummy).toHaveBeenCalledTimes(1);
    expect(verify).toHaveBeenCalledTimes(1);

    dummy.mockClear();
    verify.mockClear();

    // Known email, wrong password: no dummy, and the same single verification.
    await login('rajesh@example.com', 'wrong-password-1234');
    expect(dummy).not.toHaveBeenCalled();
    expect(verify).toHaveBeenCalledTimes(1);

    dummy.mockRestore();
    verify.mockRestore();
  });

  it('does not set cookies when the login fails', async () => {
    const { res, jar } = await login(
      'rajesh@example.com',
      'wrong-password-1234',
    );
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(jar.names()).toEqual([]);
  });

  it('refuses a disabled account, but only tells someone who knows the password', async () => {
    await ctx.prisma.user.updateMany({ data: { status: UserStatus.disabled } });
    const right = (await login()).res;
    expect(right.status).toBe(403);
    expect(errorOf(right).code).toBe('ACCOUNT_DISABLED');
    const wrong = (await login('rajesh@example.com', 'wrong-password-1234'))
      .res;
    expect(wrong.status).toBe(401);
    expect(errorOf(wrong).code).toBe('INVALID_CREDENTIALS');
  });

  it('upgrades an older, weaker password hash after a correct login', async () => {
    const weaker = await hash(password, {
      memoryCost: 8192,
      timeCost: 1,
      parallelism: 1,
    });
    await ctx.prisma.user.updateMany({ data: { passwordHash: weaker } });
    expect((await login()).res.status).toBe(200);
    const user = await ctx.prisma.user.findFirstOrThrow();
    expect(user.passwordHash).toContain('m=19456,t=2,p=1');
    expect((await login()).res.status).toBe(200); // still works with the new hash
  });

  it('starts a separate, independent login each time', async () => {
    await login();
    await login();
    const families = new Set(
      (await ctx.prisma.userSession.findMany()).map(
        (session) => session.familyId,
      ),
    );
    expect(families.size).toBe(3); // registration + two logins
  });

  it('accepts an old short password (the new-password rules do not apply to login)', async () => {
    const legacy = await hash('short', {
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
    await ctx.prisma.user.updateMany({ data: { passwordHash: legacy } });
    expect((await login('rajesh@example.com', 'short')).res.status).toBe(200);
  });
});

describe('GET /v1/me and the access token', () => {
  it('needs a session', async () => {
    const res = await get(authRoutes.me);
    expect(res.status).toBe(401);
    expect(errorOf(res).code).toBe('UNAUTHENTICATED');
  });

  it('rejects a made-up cookie', async () => {
    const res = await request(ctx.server)
      .get(authRoutes.me)
      .set('Cookie', 'souniqo_access=garbage');
    expect(res.status).toBe(401);
    expect(errorOf(res).code).toBe('UNAUTHENTICATED');
  });

  it('tells the browser to refresh when the access token has merely expired', async () => {
    const { jar } = await register();
    const session = await ctx.prisma.userSession.findFirstOrThrow();
    const expired = await forgeAccessToken({
      secret: ctx.env.JWT_ACCESS_SECRET,
      userId: session.userId,
      sessionId: session.id,
      expiresInSeconds: -5,
    });
    jar.set(devCookieNames.access, expired);
    const res = await get(authRoutes.me, jar);
    expect(res.status).toBe(401);
    expect(errorOf(res).code).toBe('ACCESS_TOKEN_EXPIRED');
  });

  it('rejects a token signed with the wrong secret, even for a real user and session', async () => {
    const { jar } = await register();
    const session = await ctx.prisma.userSession.findFirstOrThrow();
    jar.set(
      devCookieNames.access,
      await forgeAccessToken({
        secret: 'attacker-secret-'.padEnd(48, 'z'),
        userId: session.userId,
        sessionId: session.id,
      }),
    );
    const res = await get(authRoutes.me, jar);
    expect(res.status).toBe(401);
    expect(errorOf(res).code).toBe('UNAUTHENTICATED');
  });

  it('rejects a correctly signed token whose session does not exist', async () => {
    const { jar } = await register();
    const session = await ctx.prisma.userSession.findFirstOrThrow();
    jar.set(
      devCookieNames.access,
      await forgeAccessToken({
        secret: ctx.env.JWT_ACCESS_SECRET,
        userId: session.userId,
        sessionId: '00000000-0000-7000-8000-000000000000',
      }),
    );
    expect((await get(authRoutes.me, jar)).status).toBe(401);
  });

  it('stops working the moment the user is disabled', async () => {
    const { jar } = await register();
    expect((await get(authRoutes.me, jar)).status).toBe(200);
    await ctx.prisma.user.updateMany({ data: { status: UserStatus.disabled } });
    expect((await get(authRoutes.me, jar)).status).toBe(401);
  });

  it('does not accept the refresh token in place of the access token', async () => {
    const { jar } = await register();
    const onlyRefresh = new CookieJar();
    onlyRefresh.set(
      devCookieNames.access,
      defined(jar.get(devCookieNames.refresh)),
    );
    expect((await get(authRoutes.me, onlyRefresh)).status).toBe(401);
  });

  it('is not sent the refresh cookie by a browser (it is limited to the auth endpoints)', async () => {
    const { jar } = await register();
    expect(jar.header(authRoutes.me)).not.toContain(devCookieNames.refresh);
    expect(jar.header(authRoutes.refresh)).toContain(devCookieNames.refresh);
    expect(jar.header(authRoutes.logout)).toContain(devCookieNames.refresh);
  });
});

describe('POST /v1/auth/refresh', () => {
  it('issues new tokens and retires the old refresh token', async () => {
    const { jar } = await register();
    const before = {
      access: jar.get(devCookieNames.access),
      refresh: jar.get(devCookieNames.refresh),
    };
    const res = await post(authRoutes.refresh, undefined, jar);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    jar.update(res);
    expect(jar.get(devCookieNames.refresh)).not.toBe(before.refresh);
    expect(jar.get(devCookieNames.access)).not.toBe(before.access);
    expect((await get(authRoutes.me, jar)).status).toBe(200);
    const sessions = await ctx.prisma.userSession.findMany({
      orderBy: { createdAt: 'asc' },
    });
    expect(sessions).toHaveLength(2);
    expect(sessions[0]?.rotatedAt).not.toBeNull();
    expect(sessions[1]?.rotatedAt).toBeNull();
    expect(sessions[0]?.familyId).toBe(sessions[1]?.familyId);
  });

  it('extends the session: the new token expires 30 days from now', async () => {
    const { jar } = await register();
    await ctx.prisma.userSession.updateMany({
      data: { expiresAt: new Date(Date.now() + 2 * dayMs) },
    });
    jar.update(await post(authRoutes.refresh, undefined, jar));
    const newest = await ctx.prisma.userSession.findFirstOrThrow({
      where: { rotatedAt: null },
    });
    expect(
      Math.abs(newest.expiresAt.getTime() - (Date.now() + 30 * dayMs)),
    ).toBeLessThan(60_000);
  });

  it('answers "retry", not "theft", when the old token is replayed within the grace period', async () => {
    const { jar } = await register();
    const stale = new CookieJar();
    stale.set(
      devCookieNames.refresh,
      defined(jar.get(devCookieNames.refresh)),
      '/v1/auth',
    );
    jar.update(await post(authRoutes.refresh, undefined, jar));

    const replay = await post(authRoutes.refresh, undefined, stale);
    expect(replay.status).toBe(409);
    expect(errorOf(replay).code).toBe('REFRESH_RETRY');
    // Nothing was revoked: the legitimate, newest token still works.
    expect(
      await ctx.prisma.userSession.count({
        where: { revokedAt: { not: null } },
      }),
    ).toBe(0);
    expect((await post(authRoutes.refresh, undefined, jar)).status).toBe(200);
  });

  it('treats a replayed old token as theft and ends the whole login', async () => {
    const { jar } = await register();
    const stolen = new CookieJar();
    stolen.set(
      devCookieNames.refresh,
      defined(jar.get(devCookieNames.refresh)),
      '/v1/auth',
    );
    jar.update(await post(authRoutes.refresh, undefined, jar));
    const accessBeforeTheft = defined(jar.get(devCookieNames.access));
    // Let the grace period pass.
    await ctx.prisma.userSession.updateMany({
      where: { rotatedAt: { not: null } },
      data: { rotatedAt: new Date(Date.now() - 60_000) },
    });

    const attack = await post(authRoutes.refresh, undefined, stolen);
    expect(attack.status).toBe(401);
    expect(errorOf(attack).code).toBe('SESSION_REVOKED');

    const rows = await ctx.prisma.userSession.findMany();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.revokedAt !== null)).toBe(true);
    // The victim's newest refresh token is dead too, and so is their access token.
    expect((await post(authRoutes.refresh, undefined, jar)).status).toBe(401);
    const stillHoldingAccess = new CookieJar();
    stillHoldingAccess.set(devCookieNames.access, accessBeforeTheft);
    expect((await get(authRoutes.me, stillHoldingAccess)).status).toBe(401);
  });

  it('lets exactly one of several simultaneous refreshes through (two tabs, or an attacker racing)', async () => {
    const { jar } = await register();
    const results = await Promise.all(
      Array.from({ length: 6 }, () => post(authRoutes.refresh, undefined, jar)),
    );
    expect(results.map((res) => res.status).sort((a, b) => a - b)).toEqual([
      200, 409, 409, 409, 409, 409,
    ]);
    for (const loser of results.filter((res) => res.status === 409)) {
      expect(errorOf(loser).code).toBe('REFRESH_RETRY');
    }
    expect(await ctx.prisma.userSession.count()).toBe(2); // the original and exactly one successor
  });

  it('does not clear the cookies on a "retry" answer (another tab just set fresh ones)', async () => {
    const { jar } = await register();
    const results = await Promise.all(
      Array.from({ length: 3 }, () => post(authRoutes.refresh, undefined, jar)),
    );
    const loser = defined(results.find((res) => res.status === 409));
    expect(loser.headers['set-cookie']).toBeUndefined();
  });

  it('refuses without a refresh cookie', async () => {
    const res = await post(authRoutes.refresh);
    expect(res.status).toBe(401);
    expect(errorOf(res).code).toBe('UNAUTHENTICATED');
  });

  it('refuses a token it has never issued, and clears the cookies', async () => {
    const jar = new CookieJar();
    jar.set(devCookieNames.refresh, 'x'.repeat(43), '/v1/auth');
    const res = await post(authRoutes.refresh, undefined, jar);
    expect(res.status).toBe(401);
    jar.update(res);
    expect(jar.get(devCookieNames.refresh)).toBeUndefined();
  });

  it('refuses an expired session', async () => {
    const { jar } = await register();
    await ctx.prisma.userSession.updateMany({
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const res = await post(authRoutes.refresh, undefined, jar);
    expect(res.status).toBe(401);
    expect(await ctx.prisma.userSession.count()).toBe(1); // nothing new was issued
  });

  it('refuses a disabled user and ends their login', async () => {
    const { jar } = await register();
    await ctx.prisma.user.updateMany({ data: { status: UserStatus.disabled } });
    const res = await post(authRoutes.refresh, undefined, jar);
    expect(res.status).toBe(403);
    expect(errorOf(res).code).toBe('ACCOUNT_DISABLED');
    expect(
      (await ctx.prisma.userSession.findFirstOrThrow()).revokedAt,
    ).not.toBeNull();
  });

  it('keeps separate logins separate: theft on one does not end the other', async () => {
    const { jar: laptop } = await register();
    const { jar: phone } = await login();
    const stolen = new CookieJar();
    stolen.set(
      devCookieNames.refresh,
      defined(laptop.get(devCookieNames.refresh)),
      '/v1/auth',
    );
    laptop.update(await post(authRoutes.refresh, undefined, laptop));
    await ctx.prisma.userSession.updateMany({
      where: { rotatedAt: { not: null } },
      data: { rotatedAt: new Date(Date.now() - 60_000) },
    });
    expect((await post(authRoutes.refresh, undefined, stolen)).status).toBe(
      401,
    ); // laptop login ended
    expect((await post(authRoutes.refresh, undefined, phone)).status).toBe(200); // phone login untouched
  });
});

describe('POST /v1/auth/logout', () => {
  it('ends the login at once: no content, cookies cleared, tokens dead', async () => {
    const { jar } = await register();
    const accessCookie = defined(jar.get(devCookieNames.access));
    const refreshCookie = defined(jar.get(devCookieNames.refresh));
    const res = await post(authRoutes.logout, undefined, jar);
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    jar.update(res);
    expect(jar.names()).toEqual([]);
    expect(cookieAttributes(res, devCookieNames.refresh)).toContain(
      'path=/v1/auth',
    );
    expect(
      (await ctx.prisma.userSession.findFirstOrThrow()).revokedAt,
    ).not.toBeNull();

    // Even a copy of the old cookies is useless now.
    const copy = new CookieJar();
    copy.set(devCookieNames.access, accessCookie);
    copy.set(devCookieNames.refresh, refreshCookie, '/v1/auth');
    expect((await get(authRoutes.me, copy)).status).toBe(401);
    expect((await post(authRoutes.refresh, undefined, copy)).status).toBe(401);
  });

  it('succeeds even when nobody is logged in', async () => {
    expect((await post(authRoutes.logout)).status).toBe(204);
  });

  it("ends only this login, not the same user's other devices", async () => {
    const { jar: laptop } = await register();
    const { jar: phone } = await login();
    await post(authRoutes.logout, undefined, laptop);
    expect((await get(authRoutes.me, phone)).status).toBe(200);
  });
});

describe('cross-site request protection', () => {
  it.each([
    ['no Origin header', null],
    ['another site', 'https://evil.example'],
    ['a look-alike host', 'http://localhost:3000.evil.example'],
    ['the right host on the wrong port', 'http://localhost:3999'],
  ])('refuses a login POST with %s', async (_label, origin) => {
    await register();
    const res = await post(
      authRoutes.login,
      { email: 'rajesh@example.com', password },
      undefined,
      origin,
    );
    expect(res.status).toBe(403);
    expect(errorOf(res).code).toBe('FORBIDDEN_ORIGIN');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('refuses a logout and a refresh sent from another site, even with valid cookies', async () => {
    const { jar } = await register();
    expect(
      (await post(authRoutes.logout, undefined, jar, 'https://evil.example'))
        .status,
    ).toBe(403);
    expect(
      (await post(authRoutes.refresh, undefined, jar, 'https://evil.example'))
        .status,
    ).toBe(403);
    expect(
      await ctx.prisma.userSession.count({
        where: { revokedAt: { not: null } },
      }),
    ).toBe(0);
  });

  it('does not require an Origin for reading', async () => {
    const { jar } = await register();
    expect((await get(authRoutes.me, jar)).status).toBe(200);
  });
});

describe('responses in general', () => {
  it('answers an unknown route with 404 in the standard error envelope', async () => {
    // Routing happens before guards, so this needs no login and reveals nothing about our routes.
    const res = await get('/v1/does-not-exist');
    expect(res.status).toBe(404);
    const error = errorOf(res);
    expect(error.code).toBe('NOT_FOUND');
    expect(error.requestId).toBe(res.headers['x-request-id']);
    expect(JSON.stringify(res.body)).not.toMatch(/\bat\s+\S+\s+\(/); // no stack trace
  });

  it('is default-deny: an existing route without a session is 401, not open', async () => {
    const res = await get(authRoutes.me);
    expect(res.status).toBe(401);
    expect(errorOf(res).requestId).toBe(res.headers['x-request-id']);
  });

  it('keeps a well-formed X-Request-Id from the caller and replaces a bad one', async () => {
    const good = await request(ctx.server)
      .get('/health/live')
      .set('X-Request-Id', 'trace-abcdef123456');
    expect(good.headers['x-request-id']).toBe('trace-abcdef123456');
    const bad = await request(ctx.server)
      .get('/health/live')
      .set('X-Request-Id', 'bad id!!');
    expect(bad.headers['x-request-id']).toMatch(/^req_[0-9a-f]{16}$/);
  });

  it('forbids caching and does not announce the framework', async () => {
    const res = await request(ctx.server).get('/health/live');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('keeps the health checks public and unwrapped', async () => {
    const res = await request(ctx.server).get('/health/live');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});

describe('in production', () => {
  it('sets prefixed, Secure cookies', async () => {
    const production = await createTestApp({
      APP_ENV: 'production',
      API_PUBLIC_PATH: '/api',
      RATE_LIMIT_ENABLED: 'true', // production refuses to run without it
    });
    try {
      await resetAuthTables(production.prisma);
      const res = await request(production.server)
        .post(authRoutes.register)
        .set('Origin', testWebOrigin)
        .send({ displayName: 'Prod', email: 'prod@example.com', password });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const access = cookieAttributes(res, '__Host-souniqo_access');
      expect(access).toEqual(
        expect.arrayContaining([
          'secure',
          'httponly',
          'path=/',
          'samesite=lax',
        ]),
      );
      expect(access.some((attribute) => attribute.startsWith('domain'))).toBe(
        false,
      );
      const refresh = cookieAttributes(res, '__Secure-souniqo_refresh');
      expect(refresh).toEqual(
        expect.arrayContaining([
          'secure',
          'httponly',
          'path=/api/v1/auth',
          'samesite=strict',
        ]),
      );
    } finally {
      await resetAuthTables(production.prisma);
      await production.close();
    }
  });
});
