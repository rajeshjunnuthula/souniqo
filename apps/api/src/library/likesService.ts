import type {
  LibraryPageQuery,
  LibraryTrackPage,
  LikeStatus,
} from '@souniqo/contracts';
import { trackNotFound } from '../catalog/catalogErrors.js';
import { withStorage } from '../common/storage.js';
import { toLibraryTrack } from './libraryTrack.js';
import type { LikesStore } from './likesStore.js';
import { pageOf, rowsToFetch, startOf } from './paging.js';
import { encodeTimeCursor } from './timeCursor.js';

export interface LikesDeps {
  store: LikesStore;
  /** Milliseconds since 1970. */
  clock: () => number;
}

/** The songs one person has liked. Every method takes the user from the login, never from the request. */
export class LikesService {
  constructor(private readonly deps: LikesDeps) {}

  async like(userId: string, trackId: string): Promise<void> {
    const { store, clock } = this.deps;
    if (!(await withStorage(() => store.trackExists(trackId)))) {
      throw trackNotFound();
    }
    await withStorage(() => store.add(userId, trackId, new Date(clock())));
  }

  async unlike(userId: string, trackId: string): Promise<void> {
    await withStorage(() => this.deps.store.remove(userId, trackId));
  }

  async list(
    userId: string,
    query: LibraryPageQuery,
  ): Promise<LibraryTrackPage> {
    const after = startOf(query.cursor);
    const rows = await withStorage(() =>
      this.deps.store.page(userId, after, rowsToFetch),
    );
    const page = pageOf(rows, (row) =>
      encodeTimeCursor({ at: row.likedAt, trackId: row.track.id }),
    );
    return {
      tracks: page.rows.map((row) => toLibraryTrack(row.track)),
      nextCursor: page.nextCursor,
    };
  }

  async status(
    userId: string,
    trackIds: readonly string[],
  ): Promise<LikeStatus> {
    const liked = await withStorage(() =>
      this.deps.store.likedAmong(userId, trackIds),
    );
    // In the order they were asked about, and only ones that were asked about.
    const likedSet = new Set(liked);
    return { likedTrackIds: trackIds.filter((id) => likedSet.has(id)) };
  }
}
