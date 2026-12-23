import { libraryPageSize } from '@souniqo/contracts';
import { Prisma } from '@souniqo/database';
import { describe, expect, it } from 'vitest';
import { ApiException } from '../common/apiException.js';
import { trackRow, uuid } from './libraryFixtures.js';
import { PlaylistsService } from './playlistsService.js';
import type {
  AddOutcome,
  CreateOutcome,
  MoveOutcome,
  PlaylistPage,
  PlaylistsStore,
  PlaylistSummaryRow,
  RemoveOutcome,
} from './playlistsStore.js';
import {
  decodePositionCursor,
  encodePositionCursor,
} from './positionCursor.js';

const now = Date.UTC(2026, 11, 23, 10, 0, 0);
const summaryRow = (n = 1): PlaylistSummaryRow => ({
  id: uuid(n),
  name: `Playlist ${n}`,
  updatedAt: new Date(now),
  trackCount: 2,
  durationMs: 400_000,
  coverUrls: ['https://cdn.example/a.jpg'],
});

type Method = keyof PlaylistsStore;

class FakeStore implements PlaylistsStore {
  readonly calls: Record<Method, unknown[][]> = {
    list: [],
    create: [],
    page: [],
    rename: [],
    delete: [],
    addTrack: [],
    removeTrack: [],
    moveTrack: [],
  };
  failWith: Error | undefined;
  failOnly: Method | undefined;
  listResult: PlaylistSummaryRow[] = [];
  createResult: CreateOutcome = { kind: 'created', summary: summaryRow() };
  pageResult: PlaylistPage | undefined = { summary: summaryRow(), rows: [] };
  renameResult: PlaylistSummaryRow | undefined = summaryRow();
  deleteResult = true;
  addResult: AddOutcome = { kind: 'done', added: true, summary: summaryRow() };
  removeResult: RemoveOutcome = { kind: 'done', summary: summaryRow() };
  moveResult: MoveOutcome = { kind: 'done', summary: summaryRow() };

  private enter(method: Method, args: unknown[]): void {
    this.calls[method].push(args);
    if (
      this.failWith !== undefined &&
      (this.failOnly === undefined || this.failOnly === method)
    ) {
      throw this.failWith;
    }
  }
  list(...args: [string]) {
    this.enter('list', args);
    return Promise.resolve(this.listResult);
  }
  create(...args: [string, string, Date]) {
    this.enter('create', args);
    return Promise.resolve(this.createResult);
  }
  page(...args: [string, string, number | undefined, number]) {
    this.enter('page', args);
    return Promise.resolve(this.pageResult);
  }
  rename(...args: [string, string, string, Date]) {
    this.enter('rename', args);
    return Promise.resolve(this.renameResult);
  }
  delete(...args: [string, string]) {
    this.enter('delete', args);
    return Promise.resolve(this.deleteResult);
  }
  addTrack(...args: [string, string, string, Date]) {
    this.enter('addTrack', args);
    return Promise.resolve(this.addResult);
  }
  removeTrack(...args: [string, string, string, Date]) {
    this.enter('removeTrack', args);
    return Promise.resolve(this.removeResult);
  }
  moveTrack(...args: [string, string, string, number, Date]) {
    this.enter('moveTrack', args);
    return Promise.resolve(this.moveResult);
  }
}

function setup() {
  const store = new FakeStore();
  return { store, service: new PlaylistsService({ store, clock: () => now }) };
}

async function failureOf(work: Promise<unknown>): Promise<ApiException> {
  try {
    await work;
  } catch (error) {
    if (error instanceof ApiException) {
      return error;
    }
    throw error;
  }
  throw new Error('expected an ApiException');
}

const me = uuid(900);
const playlist = uuid(1);
const song = uuid(7);

describe('list and create', () => {
  it('lists the given person’s playlists as public summaries', async () => {
    const { store, service } = setup();
    store.listResult = [summaryRow(1), summaryRow(2)];
    const shown = await service.list(me);
    expect(store.calls.list).toEqual([[me]]);
    expect(shown.map((p) => p.id)).toEqual([uuid(1), uuid(2)]);
    expect(shown[0]?.updatedAt).toBe(new Date(now).toISOString());
  });

  it('creates for the given person with the name and the clock time', async () => {
    const { store, service } = setup();
    const created = await service.create(me, 'Mix');
    expect(store.calls.create).toEqual([[me, 'Mix', new Date(now)]]);
    expect(created.id).toBe(uuid(1));
  });

  it('answers 409 LIMIT_REACHED when the person has the most playlists allowed', async () => {
    const { store, service } = setup();
    store.createResult = { kind: 'limitReached' };
    const error = await failureOf(service.create(me, 'Mix'));
    expect(error.getStatus()).toBe(409);
    expect(error.code).toBe('LIMIT_REACHED');
    expect(error.message).toBe('You can have up to 100 playlists.');
  });
});

describe('detail', () => {
  const entry = (position: number, changes = {}) => ({
    position,
    track: trackRow(uuid(100 + position), changes),
  });

  it('shows the summary and the songs, with isAvailable and nothing from the provider', async () => {
    const { store, service } = setup();
    store.pageResult = {
      summary: summaryRow(),
      rows: [entry(0), entry(1, { isStreamable: false })],
    };
    const detail = await service.detail(me, playlist, {});
    expect(store.calls.page).toEqual([
      [me, playlist, undefined, libraryPageSize + 1],
    ]);
    expect(detail.tracks.map((t) => [t.id, t.isAvailable])).toEqual([
      [uuid(100), true],
      [uuid(101), false],
    ]);
    expect(detail.nextCursor).toBeNull();
    expect(JSON.stringify(detail)).not.toContain('provider-');
  });

  it('answers 404 when the playlist is not the person’s (or not there)', async () => {
    const { store, service } = setup();
    store.pageResult = undefined;
    const error = await failureOf(service.detail(me, playlist, {}));
    expect(error.getStatus()).toBe(404);
    expect(error.message).toBe('Playlist not found.');
  });

  it('with more than a page, shows a page and points the cursor at the last position shown', async () => {
    const { store, service } = setup();
    store.pageResult = {
      summary: summaryRow(),
      rows: Array.from({ length: libraryPageSize + 1 }, (_u, n) => entry(n)),
    };
    const detail = await service.detail(me, playlist, {});
    expect(detail.tracks).toHaveLength(libraryPageSize);
    expect(decodePositionCursor(detail.nextCursor ?? '')).toBe(
      libraryPageSize - 1,
    );
  });

  it('exactly a page has no next page', async () => {
    const { store, service } = setup();
    store.pageResult = {
      summary: summaryRow(),
      rows: Array.from({ length: libraryPageSize }, (_u, n) => entry(n)),
    };
    expect((await service.detail(me, playlist, {})).nextCursor).toBeNull();
  });

  it('continues after the position in a cursor', async () => {
    const { store, service } = setup();
    await service.detail(me, playlist, { cursor: encodePositionCursor(49) });
    expect(store.calls.page[0]?.[2]).toBe(49);
  });

  it('answers 400 for a cursor that is not ours, without asking the database', async () => {
    const { store, service } = setup();
    const error = await failureOf(
      service.detail(me, playlist, { cursor: 'nonsense' }),
    );
    expect(error.getStatus()).toBe(400);
    expect(error.details?.[0]?.field).toBe('cursor');
    expect(store.calls.page).toEqual([]);
  });
});

describe('rename and delete', () => {
  it('renames for the given person, with the clock time', async () => {
    const { store, service } = setup();
    await service.rename(me, playlist, 'New');
    expect(store.calls.rename).toEqual([[me, playlist, 'New', new Date(now)]]);
  });

  it('answers 404 when renaming a playlist that is not theirs', async () => {
    const { store, service } = setup();
    store.renameResult = undefined;
    expect(
      (await failureOf(service.rename(me, playlist, 'New'))).getStatus(),
    ).toBe(404);
  });

  it('deletes for the given person, and answers 404 when nothing was theirs to delete', async () => {
    const { store, service } = setup();
    await service.remove(me, playlist);
    expect(store.calls.delete).toEqual([[me, playlist]]);
    store.deleteResult = false;
    expect((await failureOf(service.remove(me, playlist))).getStatus()).toBe(
      404,
    );
  });
});

describe('adding a song', () => {
  it('passes the person, playlist, song and time, and says whether it was added', async () => {
    const { store, service } = setup();
    const result = await service.addTrack(me, playlist, song);
    expect(store.calls.addTrack).toEqual([[me, playlist, song, new Date(now)]]);
    expect(result.added).toBe(true);
    expect(result.playlist.id).toBe(uuid(1));
  });

  it('says added: false when it was already there', async () => {
    const { store, service } = setup();
    store.addResult = { kind: 'done', added: false, summary: summaryRow() };
    expect((await service.addTrack(me, playlist, song)).added).toBe(false);
  });

  it.each([
    ['notFound', 404, 'NOT_FOUND', 'Playlist not found.'],
    ['noSuchTrack', 404, 'NOT_FOUND', 'Track not found.'],
    [
      'limitReached',
      409,
      'LIMIT_REACHED',
      'A playlist can hold up to 1,000 songs.',
    ],
  ] as const)(
    'answers %s with %d %s ("%s")',
    async (kind, status, code, message) => {
      const { store, service } = setup();
      store.addResult = { kind };
      const error = await failureOf(service.addTrack(me, playlist, song));
      expect([error.getStatus(), error.code, error.message]).toEqual([
        status,
        code,
        message,
      ]);
    },
  );
});

describe('removing and moving a song', () => {
  it('removes for the given person, and answers 404 only when the playlist is not theirs', async () => {
    const { store, service } = setup();
    await service.removeTrack(me, playlist, song);
    expect(store.calls.removeTrack).toEqual([
      [me, playlist, song, new Date(now)],
    ]);
    store.removeResult = { kind: 'notFound' };
    expect(
      (await failureOf(service.removeTrack(me, playlist, song))).message,
    ).toBe('Playlist not found.');
  });

  it('moves for the given person to the given place', async () => {
    const { store, service } = setup();
    await service.moveTrack(me, playlist, song, 3);
    expect(store.calls.moveTrack).toEqual([
      [me, playlist, song, 3, new Date(now)],
    ]);
  });

  it.each([
    ['notFound', 'Playlist not found.'],
    ['notInPlaylist', 'That song is not in this playlist.'],
  ] as const)(
    'answers 404 for %s with its own words',
    async (kind, message) => {
      const { store, service } = setup();
      store.moveResult = { kind };
      const error = await failureOf(service.moveTrack(me, playlist, song, 0));
      expect([error.getStatus(), error.message]).toEqual([404, message]);
    },
  );
});

describe('when the database cannot be reached', () => {
  const unreachable = () =>
    new Prisma.PrismaClientKnownRequestError('down', {
      code: 'P1001',
      clientVersion: 'test',
    });
  const runs: [Method, (service: PlaylistsService) => Promise<unknown>][] = [
    ['list', (s) => s.list(me)],
    ['create', (s) => s.create(me, 'Mix')],
    ['page', (s) => s.detail(me, playlist, {})],
    ['rename', (s) => s.rename(me, playlist, 'New')],
    ['delete', (s) => s.remove(me, playlist)],
    ['addTrack', (s) => s.addTrack(me, playlist, song)],
    ['removeTrack', (s) => s.removeTrack(me, playlist, song)],
    ['moveTrack', (s) => s.moveTrack(me, playlist, song, 0)],
  ];

  it.each(runs)(
    'a failure of the store’s %s call answers our own 503',
    async (method, run) => {
      const { store, service } = setup();
      store.failWith = unreachable();
      store.failOnly = method;
      const error = await failureOf(run(service));
      expect([error.getStatus(), error.code]).toEqual([
        503,
        'SERVICE_UNAVAILABLE',
      ]);
    },
  );

  it('does not hide a real bug as a 503', async () => {
    const { store, service } = setup();
    store.failWith = new Error('a bug');
    await expect(service.list(me)).rejects.toThrow('a bug');
  });
});
