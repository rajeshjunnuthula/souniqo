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
  moodTracks: '/v1/tracks/mood',
  aiSearch: '/v1/ai/music-search',
  likes: '/v1/me/likes',
  likeStatus: '/v1/me/likes/status',
  history: '/v1/me/history',
  recommendations: '/v1/me/recommendations',
  playbackEvents: '/v1/playback/events',
  playlists: '/v1/me/playlists',
} as const;

const encoded = encodeURIComponent;

/** One liked song (`trackId` is our own id). */
export function likePath(trackId: string): string {
  return `${apiPaths.likes}/${encoded(trackId)}`;
}

export function playlistPath(playlistId: string): string {
  return `/v1/playlists/${encoded(playlistId)}`;
}

export function playlistTracksPath(playlistId: string): string {
  return `${playlistPath(playlistId)}/tracks`;
}

export function playlistTrackPath(playlistId: string, trackId: string): string {
  return `${playlistTracksPath(playlistId)}/${encoded(trackId)}`;
}

export function playlistPositionPath(
  playlistId: string,
  trackId: string,
): string {
  return `${playlistTrackPath(playlistId, trackId)}/position`;
}

/** The play-link endpoint of one track (`trackId` is our own id, never a provider id). */
export function streamLinkPath(trackId: string): string {
  return `/v1/tracks/${encodeURIComponent(trackId)}/stream`;
}
