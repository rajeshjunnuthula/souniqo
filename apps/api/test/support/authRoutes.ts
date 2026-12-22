/** The API routes and development cookie names the e2e tests use, in one place. */
export const authRoutes = {
  register: '/v1/auth/register',
  login: '/v1/auth/login',
  refresh: '/v1/auth/refresh',
  logout: '/v1/auth/logout',
  me: '/v1/me',
} as const;

export const devCookieNames = {
  access: 'souniqo_access',
  refresh: 'souniqo_refresh',
} as const;
