import {
  artistNameMaxLength,
  genreMaxLength,
  trackSchema,
  trackTitleMaxLength,
} from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import { audiusTrack, realAudiusTracks } from './audiusFixtures.js';
import {
  normalizeAudiusTrack,
  normalizeAudiusTracks,
  type DropReason,
} from './audiusTrack.js';
import type { ProviderTrack } from './musicProvider.js';

function normalized(changes: Record<string, unknown> = {}): ProviderTrack {
  const result = normalizeAudiusTrack(audiusTrack(changes));
  if (result.status !== 'ok') {
    throw new Error(`expected a track, got a drop: ${result.reason}`);
  }
  return result.track;
}

function dropReason(changes: Record<string, unknown>): DropReason | undefined {
  const result = normalizeAudiusTrack(audiusTrack(changes));
  return result.status === 'dropped' ? result.reason : undefined;
}

describe('normalizeAudiusTrack: fields', () => {
  it('maps a normal track', () => {
    expect(normalized()).toEqual({
      provider: 'audius',
      providerTrackId: 'abc12',
      title: 'A Song',
      artistName: 'An Artist',
      albumName: null,
      artworkUrl: 'https://cdn.example/480.jpg',
      durationMs: 215_000,
      genre: 'Electronic',
      isStreamable: true,
    });
  });

  it('converts seconds to milliseconds', () => {
    expect(normalized({ duration: 1 }).durationMs).toBe(1000);
    expect(normalized({ duration: 90.5 }).durationMs).toBe(90_500);
  });

  it('copies only the fields it knows: nothing else from Audius survives', () => {
    const track = normalized({
      play_count: 99,
      secret: 'x',
      user: { name: 'A', handle: 'a', balance: 5 },
    });
    expect(Object.keys(track).sort()).toEqual([
      'albumName',
      'artistName',
      'artworkUrl',
      'durationMs',
      'genre',
      'isStreamable',
      'provider',
      'providerTrackId',
      'title',
    ]);
  });

  it('produces tracks the public contract accepts (once saved with an id)', () => {
    const { provider, providerTrackId, isStreamable, ...publicFields } =
      normalized();
    expect(provider).toBe('audius');
    expect(providerTrackId).toBe('abc12');
    expect(isStreamable).toBe(true);
    expect(
      trackSchema.safeParse({
        id: '01a29caf-fa49-76c9-9e28-e5aba876aeb0',
        ...publicFields,
      }).success,
    ).toBe(true);
  });

  it('trims the title and cuts it at the shared limit', () => {
    expect(normalized({ title: '  Hi  ' }).title).toBe('Hi');
    const long = normalized({ title: 'x'.repeat(trackTitleMaxLength + 50) });
    expect(long.title).toHaveLength(trackTitleMaxLength);
  });

  it('cuts by characters, not bytes, so an emoji is never split', () => {
    const track = normalized({
      title: '\u{1F3B5}'.repeat(trackTitleMaxLength + 1),
    });
    expect(Array.from(track.title)).toHaveLength(trackTitleMaxLength);
    expect(track.title).not.toContain('\uFFFD');
  });

  it('uses the artist handle when the name is blank', () => {
    expect(
      normalized({ user: { name: '   ', handle: 'beatmaker' } }).artistName,
    ).toBe('beatmaker');
    expect(
      normalized({ user: { name: null, handle: 'beatmaker' } }).artistName,
    ).toBe('beatmaker');
  });

  it('cuts a very long artist name and genre', () => {
    expect(
      normalized({ user: { name: 'n'.repeat(500) } }).artistName,
    ).toHaveLength(artistNameMaxLength);
    expect(normalized({ genre: 'g'.repeat(500) }).genre).toHaveLength(
      genreMaxLength,
    );
  });

  it('turns a blank or missing genre into null', () => {
    expect(normalized({ genre: '  ' }).genre).toBeNull();
    expect(normalized({ genre: null }).genre).toBeNull();
    expect(normalized({ genre: undefined }).genre).toBeNull();
  });

  it('never guesses an album', () => {
    expect(
      normalized({ album_backlink: { playlist_name: 'An Album' } }).albumName,
    ).toBeNull();
  });
});

describe('normalizeAudiusTrack: artwork', () => {
  it('prefers the 480 size, then 150, then 1000', () => {
    expect(normalized().artworkUrl).toBe('https://cdn.example/480.jpg');
    expect(
      normalized({
        artwork: {
          '150x150': 'https://cdn.example/150.jpg',
          '1000x1000': 'https://cdn.example/1000.jpg',
        },
      }).artworkUrl,
    ).toBe('https://cdn.example/150.jpg');
    expect(
      normalized({ artwork: { '1000x1000': 'https://cdn.example/1000.jpg' } })
        .artworkUrl,
    ).toBe('https://cdn.example/1000.jpg');
  });

  it('skips an unusable preferred size and falls back to the next one', () => {
    const track = normalized({
      artwork: {
        '480x480': 'http://cdn.example/insecure.jpg',
        '150x150': 'https://cdn.example/150.jpg',
      },
    });
    expect(track.artworkUrl).toBe('https://cdn.example/150.jpg');
  });

  it('ignores the list of backup hosts Audius sends inside the artwork', () => {
    const track = normalized({
      artwork: {
        '480x480': 'https://cdn.example/480.jpg',
        mirrors: ['https://a.example', 'https://b.example'],
      },
    });
    expect(track.artworkUrl).toBe('https://cdn.example/480.jpg');
  });

  it.each([
    ['a text', 'https://cdn.example/a.jpg'],
    ['a list', ['https://cdn.example/a.jpg']],
    ['a number', 7],
    [
      'a size that is not text',
      { '480x480': 123, '150x150': 'https://x.example/a.jpg' },
    ],
  ])(
    'keeps a playable track, without artwork, when the artwork is %s',
    (_name, artwork) => {
      const track = normalized({ artwork });
      expect(track.artworkUrl).toBeNull();
      expect(track.isStreamable).toBe(true);
    },
  );

  it.each([
    ['missing', undefined],
    ['null', null],
    ['empty', {}],
    ['http only', { '480x480': 'http://cdn.example/a.jpg' }],
    ['not an address', { '480x480': 'not a url' }],
    ['a script address', { '480x480': 'javascript:alert(1)' }],
    ['a data address', { '480x480': 'data:image/png;base64,AAAA' }],
    [
      'credentials in the address',
      { '480x480': 'https://user:pass@cdn.example/a.jpg' },
    ],
    ['too long', { '480x480': `https://cdn.example/${'a'.repeat(2100)}` }],
  ])('gives no artwork when it is %s', (_name, artwork) => {
    expect(normalized({ artwork }).artworkUrl).toBeNull();
  });
});

describe('normalizeAudiusTrack: playable or not', () => {
  it.each([
    ['is_streamable is false', { is_streamable: false }],
    ['is_streamable is missing', { is_streamable: undefined }],
    ['the track is deleted', { is_delete: true }],
    ['the track is unlisted', { is_unlisted: true }],
    ['the track is not available', { is_available: false }],
    ['the stream is gated', { is_stream_gated: true }],
    ['access.stream is false', { access: { stream: false, download: false } }],
  ])('is not streamable when %s', (_name, changes) => {
    expect(normalized(changes).isStreamable).toBe(false);
  });

  it('is still streamable when optional flags are missing or null', () => {
    expect(
      normalized({
        is_delete: undefined,
        is_unlisted: null,
        is_available: undefined,
        is_stream_gated: undefined,
        access: null,
      }).isStreamable,
    ).toBe(true);
  });
});

describe('normalizeAudiusTrack: bad items', () => {
  it.each([
    ['not an object', 'a string'],
    ['null', null],
    ['a number', 42],
    ['an empty object', {}],
  ])('drops %s as invalidShape', (_name, raw) => {
    expect(normalizeAudiusTrack(raw)).toEqual({
      status: 'dropped',
      reason: 'invalidShape',
    });
  });

  it.each([
    ['a missing id', { id: undefined }],
    ['an empty id', { id: '' }],
    ['a huge id', { id: 'x'.repeat(65) }],
    ['a numeric id', { id: 123 }],
    ['a missing title', { title: undefined }],
    ['a blank title', { title: '   ' }],
    ['a non-text title', { title: 5 }],
    ['a text duration', { duration: '215' }],
    ['a duration that is not a finite number', { duration: Number.NaN }],
    ['an infinite duration', { duration: Number.POSITIVE_INFINITY }],
  ])('drops a track with %s as invalidShape', (_name, changes) => {
    expect(dropReason(changes)).toBe('invalidShape');
  });

  it.each([
    ['no user', { user: undefined }],
    ['an empty user', { user: {} }],
    ['blank name and handle', { user: { name: ' ', handle: '' } }],
  ])('drops a track with %s as missingArtist', (_name, changes) => {
    expect(dropReason(changes)).toBe('missingArtist');
  });

  it.each([
    ['zero', 0],
    ['negative', -5],
    ['under a second', 0.4],
    ['over 24 hours', 24 * 60 * 60 + 1],
  ])(
    'drops a track whose duration is %s as invalidDuration',
    (_name, duration) => {
      expect(dropReason({ duration })).toBe('invalidDuration');
    },
  );

  it('accepts the duration limits themselves', () => {
    expect(normalized({ duration: 1 }).durationMs).toBe(1000);
    expect(normalized({ duration: 24 * 60 * 60 }).durationMs).toBe(86_400_000);
  });

  it('never throws, whatever it is given', () => {
    for (const weird of [
      undefined,
      Symbol('x'),
      () => 1,
      [],
      [[]],
      new Date(),
      Object.create(null),
    ]) {
      expect(() => normalizeAudiusTrack(weird)).not.toThrow();
    }
  });
});

describe('normalizeAudiusTracks: lists', () => {
  it('keeps good tracks in order and skips and counts the bad ones', () => {
    const result = normalizeAudiusTracks([
      audiusTrack({ id: 'a' }),
      null,
      audiusTrack({ id: 'b', duration: 0 }),
      audiusTrack({ id: 'c', user: {} }),
      audiusTrack({ id: 'd' }),
      { id: 'e' },
    ]);
    expect(result.tracks.map((track) => track.providerTrackId)).toEqual([
      'a',
      'd',
    ]);
    expect(result.skippedCount).toBe(4);
    expect(result.skippedByReason).toEqual({
      invalidShape: 2,
      missingArtist: 1,
      invalidDuration: 1,
    });
  });

  it('keeps unplayable tracks in the list, flagged (the catalog decides what to hide)', () => {
    const result = normalizeAudiusTracks([
      audiusTrack({ id: 'a' }),
      audiusTrack({ id: 'b', is_delete: true }),
    ]);
    expect(result.tracks.map((track) => track.isStreamable)).toEqual([
      true,
      false,
    ]);
    expect(result.skippedCount).toBe(0);
  });

  it('handles an empty list', () => {
    expect(normalizeAudiusTracks([])).toEqual({
      tracks: [],
      skippedCount: 0,
      skippedByReason: {
        invalidShape: 0,
        missingArtist: 0,
        invalidDuration: 0,
      },
    });
  });

  it('does not share counters between calls', () => {
    normalizeAudiusTracks([null]);
    expect(normalizeAudiusTracks([]).skippedCount).toBe(0);
    expect(
      normalizeAudiusTracks([audiusTrack()]).skippedByReason.invalidShape,
    ).toBe(0);
  });
});

describe('real Audius samples', () => {
  const result = normalizeAudiusTracks(realAudiusTracks);

  it('are all accepted', () => {
    expect(result.skippedCount).toBe(0);
    expect(result.tracks).toHaveLength(2);
  });

  it('come out in our shape, with seconds turned into milliseconds', () => {
    const [first] = result.tracks;
    expect(first).toMatchObject({
      provider: 'audius',
      providerTrackId: 'YmJWK',
      title: 'kirbytape mix vol. 13 - lofi house edition',
      artistName: 'omgkirby',
      durationMs: 1_690_000,
      genre: 'Electronic',
      isStreamable: true,
    });
    expect(first?.artworkUrl).toMatch(/^https:\/\//);
  });
});
