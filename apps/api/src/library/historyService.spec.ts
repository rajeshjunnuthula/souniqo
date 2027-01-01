import { libraryPageSize } from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import { Prisma } from '@souniqo/database';
import { ApiException } from '../common/apiException.js';
import { HistoryService } from './historyService.js';
import type { HistoryRow, HistoryStore } from './historyStore.js';
import { trackRow, uuid } from './libraryFixtures.js';
import { decodeTimeCursor, type TimeCursor } from './timeCursor.js';

const now = Date.UTC(2026, 11, 23, 10, 0, 0);

class FakeHistoryStore implements HistoryStore {
  readonly pages: {
    userId: string;
    after: TimeCursor | undefined;
    take: number;
  }[] = [];
  rows: HistoryRow[] = [];
  failWith: Error | undefined;
  failOnly: keyof HistoryStore | undefined;
  private maybeFail(method: keyof HistoryStore): void {
    if (
      this.failWith !== undefined &&
      (this.failOnly === undefined || this.failOnly === method)
    ) {
      throw this.failWith;
    }
  }
  page(
    userId: string,
    after: TimeCursor | undefined,
    take: number,
  ): Promise<HistoryRow[]> {
    this.maybeFail('page');
    this.pages.push({ userId, after, take });
    return Promise.resolve(this.rows);
  }
}

function setup() {
  const store = new FakeHistoryStore();
  return { store, service: new HistoryService({ store }) };
}

const playedRow = (n: number, playCount = 1): HistoryRow => ({
  track: trackRow(uuid(n)),
  lastPlayedAt: new Date(now - n * 60_000),
  playCount,
});

describe('list', () => {
  it('shows when each song was last played and how many times, as text and a number', async () => {
    const { store, service } = setup();
    store.rows = [playedRow(1, 3)];
    const page = await service.list(uuid(900), {});
    expect(page.tracks[0]).toMatchObject({
      id: uuid(1),
      isAvailable: true,
      lastPlayedAt: new Date(now - 60_000).toISOString(),
      playCount: 3,
    });
    expect(JSON.stringify(page)).not.toContain('provider-');
  });

  it('asks for the given user and one row more than a page', async () => {
    const { store, service } = setup();
    await service.list(uuid(900), {});
    expect(store.pages).toEqual([
      { userId: uuid(900), after: undefined, take: libraryPageSize + 1 },
    ]);
  });

  it('with more than a page, points the cursor at the last song shown', async () => {
    const { store, service } = setup();
    store.rows = Array.from({ length: libraryPageSize + 1 }, (_u, index) =>
      playedRow(index + 1),
    );
    const page = await service.list(uuid(900), {});
    expect(page.tracks).toHaveLength(libraryPageSize);
    const cursor = decodeTimeCursor(page.nextCursor ?? '');
    expect(cursor?.trackId).toBe(uuid(libraryPageSize));
    expect(cursor?.at).toEqual(store.rows[libraryPageSize - 1]?.lastPlayedAt);
  });

  it('answers 400 for a cursor that is not ours', async () => {
    const { service } = setup();
    await expect(
      service.list(uuid(900), { cursor: 'nope' }),
    ).rejects.toBeInstanceOf(ApiException);
  });
});

describe('when the database cannot be reached', () => {
  const unreachable = () =>
    new Prisma.PrismaClientKnownRequestError('down', {
      code: 'P1001',
      clientVersion: 'test',
    });

  it.each([
    ['page', (service: HistoryService) => service.list(uuid(900), {})],
  ] as const)(
    "a failure of the store's %s call alone answers our own 503",
    async (method, run) => {
      const { store, service } = setup();
      store.failWith = unreachable();
      store.failOnly = method;
      await expect(run(service)).rejects.toMatchObject({
        code: 'SERVICE_UNAVAILABLE',
      });
    },
  );

  it('does not hide a real bug as a 503', async () => {
    const { store, service } = setup();
    store.failWith = new Error('a bug');
    await expect(service.list(uuid(900), {})).rejects.toThrow('a bug');
  });
});
