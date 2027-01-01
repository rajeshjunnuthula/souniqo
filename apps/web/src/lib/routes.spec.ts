import { describe, expect, it } from 'vitest';
import { playlistHref, routes, searchHref } from './routes';

describe('searchHref', () => {
  it('puts the text in the q parameter', () => {
    expect(searchHref('lofi beats')).toBe('/search?q=lofi%20beats');
  });

  it('says so when the text describes a mood', () => {
    const params = new URL(searchHref('calm & slow', 'mood'), 'http://x')
      .searchParams;
    expect(params.get('q')).toBe('calm & slow');
    expect(params.get('by')).toBe('mood');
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

describe('playlistHref', () => {
  it('is the page of that playlist', () => {
    expect(playlistHref('019b2c00-0000-7000-8000-0000000000aa')).toBe(
      '/playlists/019b2c00-0000-7000-8000-0000000000aa',
    );
  });

  it('cannot be made to point somewhere else by a strange id', () => {
    expect(playlistHref('../login?x=1#y')).toBe(
      '/playlists/..%2Flogin%3Fx%3D1%23y',
    );
  });
});

describe('the library pages', () => {
  it('live under /library, except a playlist', () => {
    expect(routes.library).toBe('/library');
    expect(routes.likedSongs).toBe('/library/liked');
    expect(routes.recentlyPlayed).toBe('/library/recent');
  });
});
