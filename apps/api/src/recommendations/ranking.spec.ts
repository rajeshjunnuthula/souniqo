import type { Track } from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import {
  candidatesFromArtistSearch,
  candidatesFromTrending,
  mergeCandidates,
  rank,
  type Candidate,
} from './ranking.js';
import type { Taste } from './taste.js';

function song(id: string, changes: Partial<Track> = {}): Track {
  return {
    id,
    title: `Title ${id}`,
    artistName: `Artist ${id}`,
    albumName: null,
    artworkUrl: null,
    durationMs: 200_000,
    genre: null,
    ...changes,
  };
}
function candidate(
  id: string,
  standing: number,
  changes: Partial<Track> = {},
): Candidate {
  return { track: song(id, changes), standing };
}
function taste(
  parts: {
    artists?: [string, number][];
    genres?: [string, number][];
    tracks?: [string, number][];
  } = {},
): Taste {
  return {
    artists: new Map(parts.artists),
    genres: new Map(parts.genres),
    tracks: new Map(parts.tracks),
    topArtists: [],
    topGenres: [],
  };
}
const idsOf = (tracks: readonly Track[]) => tracks.map((track) => track.id);

describe('candidates', () => {
  it('counts a higher place in a list for more', () => {
    expect(
      candidatesFromTrending([song('a'), song('b')]).map((c) => c.standing),
    ).toEqual([1, 0.98]);
  });

  it("keeps only the artist's own songs from a search for them, by their place among those", () => {
    const found = candidatesFromArtistSearch(
      [
        song('a', { artistName: 'ANA' }),
        song('b', { artistName: 'Ana Tribute Band' }),
      ],
      'Ana',
    );
    expect(found).toEqual([
      { track: song('a', { artistName: 'ANA' }), standing: 1 },
    ]);
  });

  it('merges one song from several lists, keeping its best standing either way round', () => {
    const merged = mergeCandidates([
      candidate('a', 0.2),
      candidate('a', 0.9),
      candidate('a', 0.5),
    ]);
    expect(merged).toEqual([candidate('a', 0.9)]);
  });
});

describe('rank', () => {
  it('orders by place in the list when nothing is known, and says so', () => {
    const ranked = rank(
      [candidate('a', 0.1), candidate('b', 0.9)],
      taste(),
      20,
    );
    expect(idsOf(ranked)).toEqual(['b', 'a']);
    expect(ranked.map((track) => track.reason)).toEqual([
      { kind: 'trending' },
      { kind: 'trending' },
    ]);
  });

  it('puts a favourite artist or genre above something merely popular', () => {
    const ranked = rank(
      [
        candidate('hit', 1),
        candidate('genre', 0, { genre: 'Jazz' }),
        candidate('both', 0, { genre: 'Jazz', artistName: 'Ana' }),
        candidate('artist', 0.1, { artistName: 'Ana' }),
      ],
      taste({ artists: [['ana', 1]], genres: [['Jazz', 1]] }),
      20,
    );
    expect(idsOf(ranked)).toEqual(['both', 'artist', 'genre', 'hit']);
  });

  it("does not bury a favourite artist's other genres under a long trending list", () => {
    const trendingJazz = Array.from({ length: 50 }, (_, n) =>
      song(`jazz${n}`, { genre: 'Jazz' }),
    );
    const byAna = ['a', 'b'].map((id) =>
      song(id, { artistName: 'Ana', genre: 'Folk' }),
    );
    const ranked = rank(
      [
        ...candidatesFromTrending(trendingJazz),
        ...candidatesFromArtistSearch(byAna, 'Ana'),
      ],
      taste({ artists: [['ana', 1]], genres: [['Jazz', 1]] }),
      20,
    );
    expect(ranked[0]?.id).toBe('a');
    expect(idsOf(ranked)).toContain('b');
    expect(ranked.filter((track) => track.genre === 'Jazz')).toHaveLength(18);
  });

  it('pushes a disliked genre or artist below an unknown one', () => {
    const ranked = rank(
      [
        candidate('genre', 0.5, { genre: 'Metal' }),
        candidate('artist', 0.5, { artistName: 'Ben' }),
        candidate('unknown', 0.1),
      ],
      taste({ artists: [['ben', -1]], genres: [['Metal', -1]] }),
      20,
    );
    expect(ranked[0]?.id).toBe('unknown');
  });

  it('gives the stronger of artist and genre as the reason', () => {
    const reasonWith = (artist: number, genre: number) =>
      rank(
        [candidate('a', 0, { artistName: 'Ana', genre: 'Jazz' })],
        taste({ artists: [['ana', artist]], genres: [['Jazz', genre]] }),
        20,
      )[0]?.reason;
    expect(reasonWith(1, 0.5)).toEqual({ kind: 'artist', artistName: 'Ana' });
    expect(reasonWith(0.5, 1)).toEqual({ kind: 'genre', genre: 'Jazz' });
  });

  it('does not claim a liking that is too weak to mean anything', () => {
    const [track] = rank(
      [candidate('a', 1, { artistName: 'Ana', genre: 'Jazz' })],
      taste({ artists: [['ana', 0.1]], genres: [['Jazz', 0.1]] }),
      20,
    );
    expect(track?.reason).toEqual({ kind: 'trending' });
  });

  it('drops a song the person skipped away from, and keeps one they came to like', () => {
    const ranked = rank(
      [candidate('skipped', 1), candidate('liked', 0.5)],
      taste({
        tracks: [
          ['skipped', -0.1],
          ['liked', 0.1],
        ],
      }),
      20,
    );
    expect(idsOf(ranked)).toEqual(['liked']);
  });

  it('leaves out spoken word, even by a favourite artist, but keeps songs with no genre', () => {
    const ranked = rank(
      [
        candidate('podcast', 1, { genre: 'Podcasts', artistName: 'Ana' }),
        candidate('audiobook', 1, { genre: 'Audiobooks' }),
        candidate('comedy', 1, { genre: 'Comedy' }),
        candidate('poem', 1, { genre: 'Spoken Word' }),
        candidate('unlabelled', 0.1, { genre: null }),
      ],
      taste({ artists: [['ana', 1]] }),
      20,
    );
    expect(idsOf(ranked)).toEqual(['unlabelled']);
  });

  it('takes at most two songs by one artist, whatever the spelling', () => {
    const ranked = rank(
      [
        candidate('a', 1, { artistName: 'Ana' }),
        candidate('b', 0.9, { artistName: 'ANA' }),
        candidate('c', 0.8, { artistName: 'ana ' }),
        candidate('d', 0.1),
      ],
      taste(),
      20,
    );
    expect(idsOf(ranked)).toEqual(['a', 'b', 'd']);
  });

  it('shows a song uploaded twice once, but not two artists with the same title', () => {
    const ranked = rank(
      [
        candidate('a', 1, { artistName: 'Ana', title: 'Rain' }),
        candidate('b', 0.9, { artistName: 'Ana', title: 'RAIN ' }),
        candidate('c', 0.8, { artistName: 'Ben', title: 'Rain' }),
      ],
      taste(),
      20,
    );
    expect(idsOf(ranked)).toEqual(['a', 'c']);
  });

  it('stops at the number asked for, and breaks ties the same way every time', () => {
    const tied = ['c', 'a', 'b'].map((id) => candidate(id, 0.5));
    expect(idsOf(rank(tied, taste(), 2))).toEqual(['a', 'b']);
    expect(idsOf(rank([...tied].reverse(), taste(), 2))).toEqual(['a', 'b']);
  });
});
