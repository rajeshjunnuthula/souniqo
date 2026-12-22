/** Every page the app links to. Links and redirects use these, never typed-out paths. */
export const routes = {
  home: '/',
  search: '/search',
  login: '/login',
  register: '/register',
} as const;

/** The address of the results for a search. The text is encoded, so any characters are safe. */
export function searchHref(text: string): string {
  return `${routes.search}?q=${encodeURIComponent(text)}`;
}
