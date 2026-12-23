import type { HistoryPage, LibraryPageQuery } from '@souniqo/contracts';
import { trackNotFound } from '../catalog/catalogErrors.js';
import { withStorage } from '../common/storage.js';
import type { HistoryStore } from './historyStore.js';
import { toLibraryTrack } from './libraryTrack.js';
import { pageOf, rowsToFetch, startOf } from './paging.js';
import { encodeTimeCursor } from './timeCursor.js';

export interface HistoryDeps {
  store: HistoryStore;
  /** Milliseconds since 1970. */
  clock: () => number;
}

/** What one person played lately. Every method takes the user from the login, never from the request. */
export class HistoryService {
  constructor(private readonly deps: HistoryDeps) {}

  async record(userId: string, trackId: string): Promise<void> {
    const { store, clock } = this.deps;
    if (!(await withStorage(() => store.trackExists(trackId)))) {
      throw trackNotFound();
    }
    await withStorage(() => store.record(userId, trackId, new Date(clock())));
  }

  async list(userId: string, query: LibraryPageQuery): Promise<HistoryPage> {
    const after = startOf(query.cursor);
    const rows = await withStorage(() =>
      this.deps.store.page(userId, after, rowsToFetch),
    );
    const page = pageOf(rows, (row) =>
      encodeTimeCursor({ at: row.lastPlayedAt, trackId: row.track.id }),
    );
    return {
      tracks: page.rows.map((row) => ({
        ...toLibraryTrack(row.track),
        lastPlayedAt: row.lastPlayedAt.toISOString(),
        playCount: row.playCount,
      })),
      nextCursor: page.nextCursor,
    };
  }
}
