import { describe, expect, it } from 'vitest';
import { routes } from '@/lib/routes';
import { isActive, navItems } from './sidebar';

describe('sidebar navigation', () => {
  it('links to home, search and the library using the shared route list', () => {
    expect(navItems.map((item) => item.href)).toEqual([
      routes.home,
      routes.search,
      routes.library,
    ]);
  });

  it('shows the library link only in the phone bar (larger screens have the library section)', () => {
    expect(
      navItems
        .filter((item) => item.phoneOnly === true)
        .map((item) => item.label),
    ).toEqual(['Library']);
  });

  it('highlights Home only on the home page itself', () => {
    expect(isActive('/', routes.home)).toBe(true);
    expect(isActive('/search', routes.home)).toBe(false);
  });

  it('highlights Library on the library pages and on a playlist', () => {
    const library = navItems.find((item) => item.href === routes.library);
    for (const pathname of [
      '/library',
      '/library/liked',
      '/library/recent',
      '/playlists/abc',
    ]) {
      expect(isActive(pathname, routes.library, library?.alsoActiveOn)).toBe(
        true,
      );
    }
    expect(isActive('/search', routes.library, library?.alsoActiveOn)).toBe(
      false,
    );
    expect(isActive('/', routes.library, library?.alsoActiveOn)).toBe(false);
  });

  it('highlights Search on the search page and anything under it', () => {
    expect(isActive('/search', routes.search)).toBe(true);
    expect(isActive('/search/anything', routes.search)).toBe(true);
    expect(isActive('/', routes.search)).toBe(false);
    expect(isActive('/login', routes.search)).toBe(false);
  });
});
