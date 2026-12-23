import { libraryPageSize } from '@souniqo/contracts';
import { Prisma } from '@souniqo/database';
import { describe, expect, it } from 'vitest';
import { ApiException } from '../common/apiException.js';
import { trackRow, uuid } from './libraryFixtures.js';
import { LikesService } from './likesService.js';
import type { LikeRow, LikesStore } from './likesStore.js';
import {
  decodeTimeCursor,
  encodeTimeCursor,
  type TimeCursor,
} from './timeCursor.js';

const now = Date.UTC(2026, 11, 23, 10, 0, 0);

class FakeLikesStore implements LikesStore {
  readonly known = new Set<string>();
  readonly calls = {
    add: [] as { userId: string; trackId: string; at: Date }[],
    remove: [] as { userId: string; trackId: string }[],
    page: [] as {
      userId: string;
      after: TimeCursor | undefined;
      take: number;
    }[],
    likedAmong: [] as { userId: string; trackIds: readonly string[] }[],
  };
  rows: LikeRow[] = [];
  liked: string[] = [];
  failWith: Error | undefined;
  /** When set, only this store method fails; otherwise they all do. */
  failOnly: keyof LikesStore | undefined;

  private maybeFail(method: keyof LikesStore): void {
    if (
      this.failWith !== undefined &&
      (this.failOnly === undefined || this.failOnly === method)
    ) {
      throw this.failWith;
    }
  }
  trackExists(trackId: string): Promise<boolean> {
    this.maybeFail('trackExists');
    return Promise.resolve(this.known.has(trackId));
  }
  add(userId: string, trackId: string, at: Date): Promise<void> {
    this.maybeFail('add');
    this.calls.add.push({ userId, trackId, at });
    return Promise.resolve();
  }
  remove(userId: string, trackId: string): Promise<void> {
    this.maybeFail('remove');
    this.calls.remove.push({ userId, trackId });
    return Promise.resolve();
  }
  page(
    userId: string,
    after: TimeCursor | undefined,
    take: number,
  ): Promise<LikeRow[]> {
    this.maybeFail('page');
    this.calls.page.push({ userId, after, take });
    return Promise.resolve(this.rows);
  }
  likedAmong(userId: string, trackIds: readonly string[]): Promise<string[]> {
    this.maybeFail('likedAmong');
    this.calls.likedAmong.push({ userId, trackIds });
    return Promise.resolve(this.liked);
  }
}

function setup() {
  const store = new FakeLikesStore();
  const service = new LikesService({ store, clock: () => now });
  return { store, service };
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

const likeRow = (n: number, minutesAgo = n): LikeRow => ({
  track: trackRow(uuid(n)),
  likedAt: new Date(now - minutesAgo * 60_000),
});

describe('like and unlike', () => {
  it('likes a song that exists, for the given user, at the clock time', async () => {
    const { store, service } = setup();
    store.known.add(uuid(1));
    await service.like(uuid(900), uuid(1));
    expect(store.calls.add).toEqual([
      { userId: uuid(900), trackId: uuid(1), at: new Date(now) },
    ]);
  });

  it('answers 404 for a song we do not have, and likes nothing', async () => {
    const { store, service } = setup();
    const error = await failureOf(service.like(uuid(900), uuid(1)));
    expect(error.getStatus()).toBe(404);
    expect(error.code).toBe('NOT_FOUND');
    expect(store.calls.add).toEqual([]);
  });

  it('unlikes for the given user, without checking the song exists (so it is always safe to repeat)', async () => {
    const { store, service } = setup();
    await service.unlike(uuid(900), uuid(1));
    expect(store.calls.remove).toEqual([
      { userId: uuid(900), trackId: uuid(1) },
    ]);
  });
});

describe('list', () => {
  it('asks the database for the given user, one row more than a page', async () => {
    const { store, service } = setup();
    await service.list(uuid(900), {});
    expect(store.calls.page).toEqual([
      { userId: uuid(900), after: undefined, take: libraryPageSize + 1 },
    ]);
  });

  it('shows songs with isAvailable, nothing from the provider, and no next page when it is the end', async () => {
    const { store, service } = setup();
    store.rows = [
      likeRow(1),
      {
        track: trackRow(uuid(2), { isStreamable: false }),
        likedAt: new Date(now),
      },
    ];
    const page = await service.list(uuid(900), {});
    expect(page.tracks.map((track) => [track.id, track.isAvailable])).toEqual([
      [uuid(1), true],
      [uuid(2), false],
    ]);
    expect(page.nextCursor).toBeNull();
    expect(JSON.stringify(page)).not.toContain('provider-');
  });

  it('with more than a page, shows a page and a cursor that points at the last song shown', async () => {
    const { store, service } = setup();
    store.rows = Array.from({ length: libraryPageSize + 1 }, (_u, index) =>
      likeRow(index + 1),
    );
    const page = await service.list(uuid(900), {});
    expect(page.tracks).toHaveLength(libraryPageSize);
    const cursor = decodeTimeCursor(page.nextCursor ?? '');
    expect(cursor?.trackId).toBe(uuid(libraryPageSize));
    expect(cursor?.at).toEqual(store.rows[libraryPageSize - 1]?.likedAt);
  });

  it('passes a cursor on as a place to continue after', async () => {
    const { store, service } = setup();
    const at = new Date(now - 5000);
    await service.list(uuid(900), {
      cursor: encodeTimeCursor({ at, trackId: uuid(4) }),
    });
    expect(store.calls.page[0]?.after).toEqual({ at, trackId: uuid(4) });
  });

  it('answers 400 for a cursor that is not ours, without asking the database', async () => {
    const { store, service } = setup();
    const error = await failureOf(
      service.list(uuid(900), { cursor: 'nonsense' }),
    );
    expect(error.getStatus()).toBe(400);
    expect(error.details?.[0]?.field).toBe('cursor');
    expect(store.calls.page).toEqual([]);
  });
});

describe('status', () => {
  it('answers with the liked ones among those asked about, in the order asked', async () => {
    const { store, service } = setup();
    store.liked = [uuid(3), uuid(1)];
    const status = await service.status(uuid(900), [uuid(1), uuid(2), uuid(3)]);
    expect(status).toEqual({ likedTrackIds: [uuid(1), uuid(3)] });
    expect(store.calls.likedAmong[0]?.userId).toBe(uuid(900));
  });

  it('never names a song that was not asked about, even if the store returns one', async () => {
    const { store, service } = setup();
    store.liked = [uuid(1), uuid(99)];
    expect(await service.status(uuid(900), [uuid(1), uuid(2)])).toEqual({
      likedTrackIds: [uuid(1)],
    });
  });
});

describe('when the database cannot be reached', () => {
  const unreachable = () =>
    new Prisma.PrismaClientKnownRequestError('down', {
      code: 'P1001',
      clientVersion: 'test',
    });

  it.each([
    [
      'trackExists',
      (service: LikesService) => service.like(uuid(900), uuid(1)),
    ],
    ['add', (service: LikesService) => service.like(uuid(900), uuid(1))],
    ['remove', (service: LikesService) => service.unlike(uuid(900), uuid(1))],
    ['page', (service: LikesService) => service.list(uuid(900), {})],
    [
      'likedAmong',
      (service: LikesService) => service.status(uuid(900), [uuid(1)]),
    ],
  ] as const)(
    "a failure of the store's %s call alone also answers our own 503",
    async (method, run) => {
      const { store, service } = setup();
      store.known.add(uuid(1));
      store.failWith = unreachable();
      store.failOnly = method;
      const error = await failureOf(run(service));
      expect(error.getStatus()).toBe(503);
      expect(error.code).toBe('SERVICE_UNAVAILABLE');
    },
  );

  it.each([
    ['like', (service: LikesService) => service.like(uuid(900), uuid(1))],
    ['unlike', (service: LikesService) => service.unlike(uuid(900), uuid(1))],
    ['list', (service: LikesService) => service.list(uuid(900), {})],
    ['status', (service: LikesService) => service.status(uuid(900), [uuid(1)])],
  ])('%s answers our own 503', async (_name, run) => {
    const { store, service } = setup();
    store.failWith = unreachable();
    const error = await failureOf(run(service));
    expect(error.getStatus()).toBe(503);
    expect(error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('does not hide a real bug as a 503', async () => {
    const { store, service } = setup();
    store.failWith = new Error('a bug');
    await expect(service.list(uuid(900), {})).rejects.toThrow('a bug');
  });
});
