import type { CookieOptions, Response } from 'express';
import type { Env } from '../env.js';
import type { AuthTokens } from './authTypes.js';

const dayMs = 24 * 60 * 60 * 1000;

export interface CookieNames {
  access: string;
  refresh: string;
}

/**
 * In production the cookie name prefixes make browsers enforce extra rules:
 * __Host- (Secure, Path=/, no Domain) and __Secure- (Secure).
 */
export function cookieNames(env: Env): CookieNames {
  return env.APP_ENV === 'production'
    ? { access: '__Host-souniqo_access', refresh: '__Secure-souniqo_refresh' }
    : { access: 'souniqo_access', refresh: 'souniqo_refresh' };
}

function accessOptions(env: Env): CookieOptions {
  return {
    httpOnly: true,
    secure: env.APP_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  };
}

function refreshOptions(env: Env): CookieOptions {
  return {
    httpOnly: true,
    secure: env.APP_ENV === 'production',
    sameSite: 'strict',
    // Only the auth endpoints ever receive the refresh token.
    path: `${env.API_PUBLIC_PATH}/v1/auth`,
  };
}

/**
 * Both cookies live as long as the login does (the refresh lifetime). The access cookie
 * deliberately outlives the short-lived token inside it: if the browser deleted the cookie
 * when the token expired, the server would see "no login" instead of "expired", and the
 * page would never know it should renew the session quietly.
 */
function loginLifetimeMs(env: Env): number {
  return env.REFRESH_TOKEN_TTL_DAYS * dayMs;
}

export function setAuthCookies(
  res: Response,
  env: Env,
  tokens: AuthTokens,
): void {
  const names = cookieNames(env);
  const maxAge = loginLifetimeMs(env);
  res.cookie(names.access, tokens.accessToken, {
    ...accessOptions(env),
    maxAge,
  });
  res.cookie(names.refresh, tokens.refreshToken, {
    ...refreshOptions(env),
    maxAge,
  });
}

export function clearAuthCookies(res: Response, env: Env): void {
  const names = cookieNames(env);
  res.clearCookie(names.access, accessOptions(env));
  res.clearCookie(names.refresh, refreshOptions(env));
}
