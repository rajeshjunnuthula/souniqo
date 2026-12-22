/**
 * Where the browser reaches the API: the Next.js proxy forwards `/api/*` to the API server.
 * Must match the rewrite in next.config.ts (a test checks that they agree).
 */
export const apiBasePath = '/api';

/** API endpoints, relative to `apiBasePath`. */
export const apiPaths = {
  register: '/v1/auth/register',
  login: '/v1/auth/login',
  refresh: '/v1/auth/refresh',
  logout: '/v1/auth/logout',
  me: '/v1/me',
} as const;
