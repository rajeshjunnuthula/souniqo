import type { SearchMode } from './catalog/searchMode';

/** Every page the app links to. Links and redirects use these, never typed-out paths. */
export const routes = {
  home: '/',
  search: '/search',
  library: '/library',
  likedSongs: '/library/liked',
  recentlyPlayed: '/library/recent',
  login: '/login',
  register: '/register',
} as const;

/** The address of the results for a search. The text is encoded, so any characters are safe. */
export function searchHref(text: string, mode: SearchMode = 'words'): string {
  const href = `${routes.search}?q=${encodeURIComponent(text)}`;
  return mode === 'mood' ? `${href}&by=mood` : href;
}

/** The page of one playlist. */
export function playlistHref(playlistId: string): string {
  return `/playlists/${encodeURIComponent(playlistId)}`;
}
