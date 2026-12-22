import { describe, expect, it } from 'vitest';
import {
  searchTracksQuerySchema,
  streamLinkSchema,
  trackPageSchema,
  trackPageLimitDefault,
  trackPageLimitMax,
  trackSchema,
  trendingGenres,
  trendingTracksQuerySchema,
} from './catalog.js';

const validTrack = {
  id: '01a29caf-fa49-76c9-9e28-e5aba876aeb0',
  title: 'A Song',
  artistName: 'An Artist',
  albumName: null,
  artworkUrl: 'https://example.com/a.jpg',
  durationMs: 180_000,
  genre: null,
};

describe('trackSchema', () => {
  it('accepts a normal track', () => {
    expect(trackSchema.safeParse(validTrack).success).toBe(true);
  });

  it('drops fields that are not on the allow-list', () => {
    const parsed = trackSchema.parse({
      ...validTrack,
      providerTrackId: 'YmJWK',
      provider: 'audius',
      playCount: 5,
    });
    expect(Object.keys(parsed).sort()).toEqual(Object.keys(validTrack).sort());
  });

  it.each([
    ['an http artwork address', { artworkUrl: 'http://example.com/a.jpg' }],
    ['a zero duration', { durationMs: 0 }],
    ['a fractional duration', { durationMs: 1.5 }],
    ['an empty title', { title: '' }],
    ['an id that is not a UUID', { id: 'YmJWK' }],
  ])('refuses %s', (_name, change) => {
    expect(trackSchema.safeParse({ ...validTrack, ...change }).success).toBe(
      false,
    );
  });
});

describe('trackPageSchema', () => {
  it('needs an explicit next cursor, null on the last page', () => {
    expect(
      trackPageSchema.safeParse({ tracks: [validTrack], nextCursor: null })
        .success,
    ).toBe(true);
    expect(trackPageSchema.safeParse({ tracks: [validTrack] }).success).toBe(
      false,
    );
  });
});

describe('streamLinkSchema', () => {
  it('accepts an https address and a timestamp', () => {
    expect(
      streamLinkSchema.safeParse({
        url: 'https://creatornode.example/stream?signature=x',
        expiresAt: '2026-12-22T10:00:00.000Z',
      }).success,
    ).toBe(true);
  });

  it('refuses an http address', () => {
    expect(
      streamLinkSchema.safeParse({
        url: 'http://creatornode.example/stream',
        expiresAt: '2026-12-22T10:00:00.000Z',
      }).success,
    ).toBe(false);
  });
});

describe('searchTracksQuerySchema', () => {
  it('trims and collapses whitespace in the search text', () => {
    expect(searchTracksQuerySchema.parse({ q: '  lo   fi\tbeats ' }).q).toBe(
      'lo fi beats',
    );
  });

  it.each([[''], ['   '], ['\t\n']])('refuses blank text %j', (q) => {
    expect(searchTracksQuerySchema.safeParse({ q }).success).toBe(false);
  });

  it('refuses text over 100 characters but accepts exactly 100', () => {
    expect(
      searchTracksQuerySchema.safeParse({ q: 'a'.repeat(100) }).success,
    ).toBe(true);
    expect(
      searchTracksQuerySchema.safeParse({ q: 'a'.repeat(101) }).success,
    ).toBe(false);
  });

  it('counts the length after trimming', () => {
    expect(
      searchTracksQuerySchema.safeParse({ q: ` ${'a'.repeat(100)} ` }).success,
    ).toBe(true);
  });

  it('defaults the limit and accepts the text form query strings use', () => {
    expect(searchTracksQuerySchema.parse({ q: 'x' }).limit).toBe(
      trackPageLimitDefault,
    );
    expect(searchTracksQuerySchema.parse({ q: 'x', limit: '7' }).limit).toBe(7);
  });

  it.each([['0'], ['-1'], ['2.5'], ['abc'], [String(trackPageLimitMax + 1)]])(
    'refuses limit %s',
    (limit) => {
      expect(searchTracksQuerySchema.safeParse({ q: 'x', limit }).success).toBe(
        false,
      );
    },
  );

  it('accepts the largest allowed limit', () => {
    expect(
      searchTracksQuerySchema.parse({
        q: 'x',
        limit: String(trackPageLimitMax),
      }).limit,
    ).toBe(trackPageLimitMax);
  });

  it('refuses an empty or oversized cursor', () => {
    expect(
      searchTracksQuerySchema.safeParse({ q: 'x', cursor: '' }).success,
    ).toBe(false);
    expect(
      searchTracksQuerySchema.safeParse({ q: 'x', cursor: 'a'.repeat(201) })
        .success,
    ).toBe(false);
  });
});

describe('trendingTracksQuerySchema', () => {
  it('works with no genre, and defaults the limit', () => {
    expect(trendingTracksQuerySchema.parse({})).toEqual({
      limit: trackPageLimitDefault,
    });
  });

  it('accepts every listed genre exactly as written', () => {
    for (const genre of trendingGenres) {
      expect(trendingTracksQuerySchema.parse({ genre }).genre).toBe(genre);
    }
  });

  it('has no duplicate genres', () => {
    expect(new Set(trendingGenres).size).toBe(trendingGenres.length);
  });

  it.each([
    ['electronic'],
    ['ELECTRONIC'],
    [' Electronic'],
    ['Nonsense'],
    [''],
  ])('refuses the genre %j', (genre) => {
    expect(trendingTracksQuerySchema.safeParse({ genre }).success).toBe(false);
  });

  it('shares the limit rules with search', () => {
    expect(trendingTracksQuerySchema.safeParse({ limit: '51' }).success).toBe(
      false,
    );
    expect(trendingTracksQuerySchema.parse({ limit: '50' }).limit).toBe(50);
  });
});
