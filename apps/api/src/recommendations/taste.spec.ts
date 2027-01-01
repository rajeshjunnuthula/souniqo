import { describe, expect, it } from 'vitest';
import {
  recommendationSettings,
  type SignalKind,
} from './recommendationSettings.js';
import { nameKey } from '../catalog/songKey.js';
import { tasteOf, type TasteSignal } from './taste.js';

const now = Date.UTC(2027, 0, 1);

function signal(
  kind: SignalKind,
  changes: Partial<TasteSignal> & { ageMs?: number } = {},
): TasteSignal {
  const { ageMs = 0, ...rest } = changes;
  return {
    kind,
    at: new Date(now - ageMs),
    trackId: 'song',
    artistName: 'Ana',
    genre: 'Jazz',
    ...rest,
  };
}

describe('tasteOf', () => {
  it('knows nothing about someone who did nothing', () => {
    expect(tasteOf([], now)).toEqual({
      artists: new Map(),
      genres: new Map(),
      tracks: new Map(),
      topArtists: [],
      topGenres: [],
    });
  });

  it('ranks a like over a playlist, a playlist over a finished play, and that over a start', () => {
    const kinds: SignalKind[] = ['started', 'completed', 'inPlaylist', 'liked'];
    const { artists } = tasteOf(
      kinds.map((kind) => signal(kind, { artistName: kind })),
      now,
    );
    const byStrength = [...artists]
      .sort(([, x], [, y]) => y - x)
      .map(([name]) => name);
    expect(byStrength).toEqual(['liked', 'inplaylist', 'completed', 'started']);
    expect(artists.get('liked')).toBe(1);
  });

  it('adds up everything done with one artist, genre and song', () => {
    const taste = tasteOf(
      [
        signal('completed', { artistName: 'Ana', genre: 'Jazz', trackId: 'a' }),
        signal('completed', { artistName: 'Ana', genre: 'Jazz', trackId: 'a' }),
        signal('completed', { artistName: 'Ben', genre: 'Rock', trackId: 'b' }),
      ],
      now,
    );
    expect(taste.artists).toEqual(
      new Map([
        ['ana', 1],
        ['ben', 0.5],
      ]),
    );
    expect(taste.genres).toEqual(
      new Map([
        ['Jazz', 1],
        ['Rock', 0.5],
      ]),
    );
    expect(taste.tracks).toEqual(
      new Map([
        ['a', 1],
        ['b', 0.5],
      ]),
    );
  });

  it('counts an action half as much after one half-life', () => {
    const { artists } = tasteOf(
      [
        signal('liked', { artistName: 'New' }),
        signal('liked', {
          artistName: 'Old',
          ageMs: recommendationSettings.halfLifeMs,
        }),
      ],
      now,
    );
    expect(artists.get('old')).toBeCloseTo(0.5);
  });

  it('does not count something dated in the future for more than now', () => {
    const { artists } = tasteOf(
      [
        signal('liked', { artistName: 'Now' }),
        signal('liked', {
          artistName: 'Later',
          ageMs: -recommendationSettings.halfLifeMs,
        }),
      ],
      now,
    );
    expect(artists.get('later')).toBe(artists.get('now'));
  });

  it('turns early skips into dislike, and never makes a disliked artist or genre a favourite', () => {
    const taste = tasteOf(
      [
        signal('skippedEarly'),
        signal('started', { artistName: 'Ben', genre: null }),
      ],
      now,
    );
    expect(taste.artists.get('ana')).toBe(-1);
    expect(taste.genres.get('Jazz')).toBe(-1);
    expect(taste.topArtists).toEqual(['Ben']);
    expect(taste.topGenres).toEqual([]);
  });

  it('treats different spellings as one artist and searches with a real spelling', () => {
    const taste = tasteOf(
      [
        signal('liked', { artistName: 'DJ  Ana' }),
        signal('liked', { artistName: 'dj ana ' }),
      ],
      now,
    );
    expect([...taste.artists.keys()]).toEqual(['dj ana']);
    expect(taste.topArtists).toEqual(['dj ana ']);
  });

  it('names at most the top three, strongest first, ties by name', () => {
    const names = ['Dee', 'Ben', 'Cat', 'Ana'];
    const taste = tasteOf(
      names.map((artistName) =>
        signal('completed', { artistName, genre: null }),
      ),
      now,
    );
    expect(taste.topArtists).toEqual(['Ana', 'Ben', 'Cat']);
  });

  it('leaves weak ones out of the favourites', () => {
    const taste = tasteOf(
      [
        signal('liked', { artistName: 'Ana', genre: 'Jazz' }),
        signal('started', { artistName: 'Ben', genre: 'Rock' }),
      ],
      now,
    );
    expect(taste.topArtists).toEqual(['Ana']);
    expect(taste.topGenres).toEqual(['Jazz']);
  });

  it('learns nothing about music from podcasts and other spoken word', () => {
    const spoken = ['Podcasts', 'Audiobooks', 'Comedy', 'Spoken Word'];
    const taste = tasteOf(
      spoken.map((genre) => signal('liked', { genre, artistName: genre })),
      now,
    );
    expect(taste).toEqual(tasteOf([], now));
  });

  it('skips genres without a trending list, without giving up their place', () => {
    const genres = ['Zydeco', 'Jazz', 'Rock', 'Pop', 'Folk'];
    const taste = tasteOf(
      genres.flatMap((genre, index) =>
        Array.from({ length: genres.length - index }, () =>
          signal('liked', { genre, artistName: genre }),
        ),
      ),
      now,
    );
    expect(taste.topGenres).toEqual(['Jazz', 'Rock', 'Pop']);
  });
});

describe('nameKey', () => {
  it('ignores case, spacing and Unicode form', () => {
    expect(nameKey('  Beyonce\u0301  X ')).toBe(nameKey('BEYONC\u00c9 x'));
  });
});
