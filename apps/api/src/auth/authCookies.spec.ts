import type { CookieOptions, Response } from 'express';
import { describe, expect, it } from 'vitest';
import { makeTestEnv } from '../../test/support/testEnv.js';
import {
  clearAuthCookies,
  cookieNames,
  setAuthCookies,
} from './authCookies.js';

interface Recorded {
  name: string;
  value?: string;
  options: CookieOptions;
}

function fakeResponse() {
  const set: Recorded[] = [];
  const cleared: Recorded[] = [];
  const res = {
    cookie: (name: string, value: string, options: CookieOptions) =>
      set.push({ name, value, options }),
    clearCookie: (name: string, options: CookieOptions) =>
      cleared.push({ name, options }),
  } as unknown as Response;
  return { res, set, cleared };
}

const tokens = {
  accessToken: 'access-token-value',
  refreshToken: 'refresh-token-value',
};
const dayMs = 24 * 60 * 60 * 1000;

describe('auth cookies in development', () => {
  const env = makeTestEnv({ API_PUBLIC_PATH: '/api' });

  it('uses plain names', () => {
    expect(cookieNames(env)).toEqual({
      access: 'souniqo_access',
      refresh: 'souniqo_refresh',
    });
  });

  it('sets an HttpOnly, SameSite=Lax access cookie for the whole site', () => {
    const { res, set } = fakeResponse();
    setAuthCookies(res, env, tokens);
    expect(set[0]).toEqual({
      name: 'souniqo_access',
      value: 'access-token-value',
      options: {
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        path: '/',
        maxAge: 30 * dayMs,
      },
    });
  });

  it('sets a long-lived, HttpOnly, SameSite=Strict refresh cookie only for the auth endpoints', () => {
    const { res, set } = fakeResponse();
    setAuthCookies(res, env, tokens);
    expect(set[1]).toEqual({
      name: 'souniqo_refresh',
      value: 'refresh-token-value',
      options: {
        httpOnly: true,
        secure: false,
        sameSite: 'strict',
        path: '/api/v1/auth',
        maxAge: 30 * dayMs,
      },
    });
  });

  it('follows the configured public path', () => {
    const { res, set } = fakeResponse();
    setAuthCookies(res, makeTestEnv({ API_PUBLIC_PATH: '' }), tokens);
    expect(set[1]?.options.path).toBe('/v1/auth');
  });

  it('follows the configured login lifetime', () => {
    const { res, set } = fakeResponse();
    setAuthCookies(res, makeTestEnv({ REFRESH_TOKEN_TTL_DAYS: '7' }), tokens);
    expect(set.map((cookie) => cookie.options.maxAge)).toEqual([
      7 * dayMs,
      7 * dayMs,
    ]);
  });

  it('keeps the access cookie longer than the token inside it, so the server can say "expired"', () => {
    // Regression: when the cookie lived exactly as long as the token, the browser deleted it
    // at expiry, the server saw "not logged in", and the page never renewed the session.
    const shortTokens = makeTestEnv({ ACCESS_TOKEN_TTL_SECONDS: '60' });
    const { res, set } = fakeResponse();
    setAuthCookies(res, shortTokens, tokens);
    const cookieLifetimeMs = set[0]?.options.maxAge ?? 0;
    expect(cookieLifetimeMs).toBeGreaterThan(
      shortTokens.ACCESS_TOKEN_TTL_SECONDS * 1000,
    );
    expect(cookieLifetimeMs).toBe(set[1]?.options.maxAge);
  });

  it('clears both cookies with the same path and flags they were set with', () => {
    const { res, cleared } = fakeResponse();
    clearAuthCookies(res, env);
    expect(
      cleared.map((c) => [c.name, c.options.path, c.options.sameSite]),
    ).toEqual([
      ['souniqo_access', '/', 'lax'],
      ['souniqo_refresh', '/api/v1/auth', 'strict'],
    ]);
  });
});

describe('auth cookies in production', () => {
  const env = makeTestEnv({ APP_ENV: 'production', API_PUBLIC_PATH: '/api' });

  it('uses the __Host- and __Secure- prefixes that browsers enforce', () => {
    expect(cookieNames(env)).toEqual({
      access: '__Host-souniqo_access',
      refresh: '__Secure-souniqo_refresh',
    });
  });

  it('marks both cookies Secure', () => {
    const { res, set } = fakeResponse();
    setAuthCookies(res, env, tokens);
    expect(set.map((c) => c.options.secure)).toEqual([true, true]);
  });

  it('meets the __Host- rules: Secure, Path=/, and no Domain', () => {
    const { res, set } = fakeResponse();
    setAuthCookies(res, env, tokens);
    const host = set[0];
    expect(host?.options.secure).toBe(true);
    expect(host?.options.path).toBe('/');
    expect(host?.options.domain).toBeUndefined();
  });

  it('never sets a Domain on either cookie (so they are not shared with subdomains)', () => {
    const { res, set } = fakeResponse();
    setAuthCookies(res, env, tokens);
    expect(set.every((c) => c.options.domain === undefined)).toBe(true);
  });
});
