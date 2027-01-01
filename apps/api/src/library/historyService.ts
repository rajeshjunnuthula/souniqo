import type { HistoryPage, LibraryPageQuery } from '@souniqo/contracts';
import { withStorage } from '../common/storage.js';
import type { HistoryStore } from './historyStore.js';
import { toLibraryTrack } from './libraryTrack.js';
import { pageOf, rowsToFetch, startOf } from './paging.js';
import { encodeTimeCursor } from './timeCursor.js';

export interface HistoryDeps {
  store: HistoryStore;
}

/** What one person played lately. Every method takes the user from the login, never from the request. */
export class HistoryService {
  constructor(private readonly deps: HistoryDeps) {}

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
