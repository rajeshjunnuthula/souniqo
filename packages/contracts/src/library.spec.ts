import { describe, expect, it } from 'vitest';
import { apiErrorCodeSchema } from './auth.js';
import {
  addPlaylistTrackRequestSchema,
  createPlaylistRequestSchema,
  historyTrackSchema,
  libraryPageQuerySchema,
  libraryTrackSchema,
  likeStatusMaxIds,
  likeStatusQuerySchema,
  maxTracksPerPlaylist,
  movePlaylistTrackRequestSchema,
  playlistCoverCount,
  playlistDetailResponseSchema,
  playlistIdParamSchema,
  playlistNameMaxLength,
  playlistNameSchema,
  playlistSummarySchema,
  playlistTrackParamsSchema,
  recordPlayRequestSchema,
} from './library.js';

const id = '019b2c00-0000-7000-8000-0000000000aa';
const otherId = '019b2c00-0000-7000-8000-0000000000bb';
const track = {
  id,
  title: 'Lofi',
  artistName: 'Someone',
  albumName: null,
  artworkUrl: 'https://cdn.example/a.jpg',
  durationMs: 215_000,
  genre: null,
};
const summary = {
  id,
  name: 'Late night drive',
  trackCount: 9,
  durationMs: 1_860_000,
  coverUrls: ['https://cdn.example/a.jpg'],
  updatedAt: '2026-12-23T10:00:00.000Z',
};

const nameIssues = (name: unknown): string[] => {
  const result = playlistNameSchema.safeParse(name);
  return result.success ? [] : result.error.issues.map((i) => i.message);
};

describe('limits', () => {
  it('are the numbers in the design', () => {
    expect(playlistNameMaxLength).toBe(100);
    expect(maxTracksPerPlaylist).toBe(1000);
    expect(likeStatusMaxIds).toBe(50);
    expect(playlistCoverCount).toBe(4);
  });
});

describe('playlistNameSchema', () => {
  it('trims and turns runs of spaces and line breaks into one space', () => {
    expect(playlistNameSchema.parse('  Late   night\n\tdrive  ')).toBe(
      'Late night drive',
    );
  });

  it('keeps case, punctuation and other scripts as they are', () => {
    expect(playlistNameSchema.parse('Rock & Roll! 日本語')).toBe(
      'Rock & Roll! 日本語',
    );
  });

  it.each([
    ['a single character', 'a'],
    ['exactly 100 characters', 'b'.repeat(100)],
    ['100 emoji (counted as characters)', '🎵'.repeat(100)],
    ['an emoji with a joiner', '👩‍💻 coding'],
  ])('accepts %s', (_label, name) => {
    expect(nameIssues(name)).toEqual([]);
  });

  it.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['only line breaks', '\n\n'],
  ])('refuses a name that is %s, in words', (_label, name) => {
    expect(nameIssues(name)).toEqual(['Give the playlist a name.']);
  });

  it('refuses 101 characters, counting emoji as one each', () => {
    expect(nameIssues('x'.repeat(101))).toEqual([
      'Use at most 100 characters.',
    ]);
    expect(nameIssues('🎵'.repeat(101))).toEqual([
      'Use at most 100 characters.',
    ]);
  });

  it.each([
    ['a null character', 'Mix\u0000'],
    ['a bell character', 'Mi\u0007x'],
    ['a text-direction override', 'Mix‮fdp.exe'],
    ['an isolate', 'Mix⁦x'],
  ])('refuses %s', (_label, name) => {
    expect(nameIssues(name)).toEqual([
      'Remove the hidden characters from the name.',
    ]);
  });

  it.each([42, null, undefined, {}, ['Mix']])(
    'refuses %j (not text)',
    (value) => {
      expect(nameIssues(value)).not.toEqual([]);
    },
  );
});

describe('request bodies keep only what they are for', () => {
  it('create ignores an owner id or anything else the browser adds', () => {
    const parsed = createPlaylistRequestSchema.parse({
      name: 'Mix',
      ownerId: otherId,
      id: otherId,
      isAdmin: true,
    });
    expect(parsed).toEqual({ name: 'Mix' });
  });

  it('add keeps only the track id', () => {
    expect(
      addPlaylistTrackRequestSchema.parse({
        trackId: id,
        position: 0,
        playlistId: otherId,
      }),
    ).toEqual({ trackId: id });
  });

  it('record-a-play keeps only the track id', () => {
    expect(
      recordPlayRequestSchema.parse({ trackId: id, playCount: 999 }),
    ).toEqual({
      trackId: id,
    });
  });

  it.each(['abc', '123', '', 5, null])(
    'refuses %j as a track id',
    (trackId) => {
      expect(addPlaylistTrackRequestSchema.safeParse({ trackId }).success).toBe(
        false,
      );
      expect(recordPlayRequestSchema.safeParse({ trackId }).success).toBe(
        false,
      );
    },
  );

  it('refuses an Audius-style id (only our own UUIDs are accepted)', () => {
    expect(
      addPlaylistTrackRequestSchema.safeParse({ trackId: 'YmJWK' }).success,
    ).toBe(false);
  });
});

describe('movePlaylistTrackRequestSchema', () => {
  it.each([0, 1, 500, maxTracksPerPlaylist - 1])(
    'accepts position %d',
    (position) => {
      expect(movePlaylistTrackRequestSchema.parse({ position })).toEqual({
        position,
      });
    },
  );

  it.each([
    -1,
    maxTracksPerPlaylist,
    1.5,
    '3',
    null,
    Number.NaN,
    Number.POSITIVE_INFINITY,
  ])('refuses position %j', (position) => {
    expect(movePlaylistTrackRequestSchema.safeParse({ position }).success).toBe(
      false,
    );
  });

  it('refuses a missing position', () => {
    expect(movePlaylistTrackRequestSchema.safeParse({}).success).toBe(false);
  });
});

describe('addresses and queries', () => {
  it('playlist addresses need UUIDs', () => {
    expect(playlistIdParamSchema.safeParse({ playlistId: id }).success).toBe(
      true,
    );
    expect(
      playlistIdParamSchema.safeParse({ playlistId: 'mine' }).success,
    ).toBe(false);
    expect(
      playlistTrackParamsSchema.safeParse({ playlistId: id, trackId: otherId })
        .success,
    ).toBe(true);
    expect(
      playlistTrackParamsSchema.safeParse({ playlistId: id, trackId: 'nope' })
        .success,
    ).toBe(false);
  });

  it('the cursor is optional, and bounded', () => {
    expect(libraryPageQuerySchema.parse({})).toEqual({});
    expect(libraryPageQuerySchema.parse({ cursor: 'abc' })).toEqual({
      cursor: 'abc',
    });
    expect(libraryPageQuerySchema.safeParse({ cursor: '' }).success).toBe(
      false,
    );
    expect(
      libraryPageQuerySchema.safeParse({ cursor: 'x'.repeat(201) }).success,
    ).toBe(false);
  });

  it('the page size cannot be chosen by the browser', () => {
    expect(
      libraryPageQuerySchema.parse({ cursor: 'abc', limit: '1000' }),
    ).toEqual({
      cursor: 'abc',
    });
  });
});

describe('likeStatusQuerySchema', () => {
  it('turns a comma list into the ids', () => {
    expect(
      likeStatusQuerySchema.parse({ trackIds: `${id},${otherId}` }),
    ).toEqual({
      trackIds: [id, otherId],
    });
    expect(likeStatusQuerySchema.parse({ trackIds: id })).toEqual({
      trackIds: [id],
    });
  });

  it('accepts 50 songs and refuses 51', () => {
    const ids = (count: number): string =>
      Array.from(
        { length: count },
        (_u, n) => `019b2c00-0000-7000-8000-${String(n).padStart(12, '0')}`,
      ).join(',');
    expect(likeStatusQuerySchema.safeParse({ trackIds: ids(50) }).success).toBe(
      true,
    );
    expect(likeStatusQuerySchema.safeParse({ trackIds: ids(51) }).success).toBe(
      false,
    );
  });

  it.each([
    ['nothing', ''],
    ['an empty entry', `${id},,${otherId}`],
    ['a trailing comma', `${id},`],
    ['a bad id', `${id},nope`],
    ['the same song twice', `${id},${id}`],
    ['spaces', `${id}, ${otherId}`],
  ])('refuses %s', (_label, trackIds) => {
    expect(likeStatusQuerySchema.safeParse({ trackIds }).success).toBe(false);
  });

  it('refuses the same field given twice (an array) or missing', () => {
    expect(
      likeStatusQuerySchema.safeParse({ trackIds: [id, otherId] }).success,
    ).toBe(false);
    expect(likeStatusQuerySchema.safeParse({}).success).toBe(false);
  });
});

describe('what the API sends back', () => {
  it('a library song is the public song plus isAvailable, and nothing else', () => {
    expect(
      libraryTrackSchema.parse({
        ...track,
        isAvailable: false,
        providerTrackId: 'YmJWK',
      }),
    ).toEqual({
      ...track,
      isAvailable: false,
    });
    expect(libraryTrackSchema.safeParse(track).success).toBe(false);
  });

  it('a history song adds when it was last played and how many times', () => {
    const entry = {
      ...track,
      isAvailable: true,
      lastPlayedAt: '2026-12-23T10:00:00.000Z',
      playCount: 3,
    };
    expect(historyTrackSchema.parse(entry)).toEqual(entry);
    expect(
      historyTrackSchema.safeParse({ ...entry, playCount: 0 }).success,
    ).toBe(false);
    expect(
      historyTrackSchema.safeParse({ ...entry, lastPlayedAt: 'yesterday' })
        .success,
    ).toBe(false);
  });

  it('a playlist summary needs https covers, at most four', () => {
    expect(playlistSummarySchema.parse(summary)).toEqual(summary);
    expect(
      playlistSummarySchema.safeParse({
        ...summary,
        coverUrls: Array(5).fill('https://cdn.example/a.jpg'),
      }).success,
    ).toBe(false);
    expect(
      playlistSummarySchema.safeParse({
        ...summary,
        coverUrls: ['http://cdn.example/a.jpg'],
      }).success,
    ).toBe(false);
    expect(
      playlistSummarySchema.safeParse({ ...summary, trackCount: -1 }).success,
    ).toBe(false);
  });

  it('a playlist answer carries the summary, a page of songs and a cursor', () => {
    const body = {
      data: {
        playlist: summary,
        tracks: [{ ...track, isAvailable: true }],
        nextCursor: null,
      },
      meta: { requestId: 'req_1' },
    };
    expect(playlistDetailResponseSchema.parse(body)).toEqual(body);
  });
});

describe('error codes', () => {
  it('includes LIMIT_REACHED for the playlist and song caps', () => {
    expect(apiErrorCodeSchema.options).toContain('LIMIT_REACHED');
  });
});
