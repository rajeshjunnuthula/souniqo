import type { RecommendedTrack } from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import { reasonText, shelfPage } from './shelf';

const tracks: RecommendedTrack[] = [
  {
    id: '019b2c00-0000-7000-8000-0000000000aa',
    title: 'A Song',
    artistName: 'An Artist',
    albumName: null,
    artworkUrl: null,
    durationMs: 200_000,
    genre: 'Jazz',
    reason: { kind: 'trending' },
  },
];

describe('shelfPage', () => {
  it('shows songs picked from what the person likes, as one page', () => {
    expect(shelfPage({ basis: 'taste', tracks })).toEqual({
      tracks,
      nextCursor: null,
    });
  });

  it('shows nothing to someone we do not know yet', () => {
    expect(shelfPage({ basis: 'trending', tracks }).tracks).toEqual([]);
  });
});

describe('reasonText', () => {
  it('has words for every reason', () => {
    expect(reasonText({ kind: 'artist', artistName: 'Ana' })).toBe(
      'An artist you like',
    );
    expect(reasonText({ kind: 'genre', genre: 'Jazz' })).toBe(
      'Because you like Jazz',
    );
    expect(reasonText({ kind: 'trending' })).toBe('Trending now');
  });
});
