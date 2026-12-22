import { describe, expect, it } from 'vitest';
import { routes } from '@/lib/routes';
import { isActive, navItems } from './sidebar';

describe('sidebar navigation', () => {
  it('links to home and search using the shared route list', () => {
    expect(navItems.map((item) => item.href)).toEqual([
      routes.home,
      routes.search,
    ]);
  });

  it('highlights Home only on the home page itself', () => {
    expect(isActive('/', routes.home)).toBe(true);
    expect(isActive('/search', routes.home)).toBe(false);
  });

  it('highlights Search on the search page and anything under it', () => {
    expect(isActive('/search', routes.search)).toBe(true);
    expect(isActive('/search/anything', routes.search)).toBe(true);
    expect(isActive('/', routes.search)).toBe(false);
    expect(isActive('/login', routes.search)).toBe(false);
  });
});
