import { describe, expect, it } from 'vitest';
import { routes, searchHref } from './routes';

describe('searchHref', () => {
  it('puts the text in the q parameter', () => {
    expect(searchHref('lofi beats')).toBe('/search?q=lofi%20beats');
  });

  it('keeps characters that would change the address from doing so', () => {
    const href = searchHref('rock & roll #1 = 50%/日本');
    expect(href.startsWith(`${routes.search}?q=`)).toBe(true);
    expect(href).not.toMatch(/[&# ]/);
    expect(new URL(href, 'http://x').searchParams.get('q')).toBe(
      'rock & roll #1 = 50%/日本',
    );
  });
});
