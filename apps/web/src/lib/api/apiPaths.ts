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
  searchTracks: '/v1/tracks/search',
  trendingTracks: '/v1/tracks/trending',
} as const;

/** The play-link endpoint of one track (`trackId` is our own id, never a provider id). */
export function streamLinkPath(trackId: string): string {
  return `/v1/tracks/${encodeURIComponent(trackId)}/stream`;
}
