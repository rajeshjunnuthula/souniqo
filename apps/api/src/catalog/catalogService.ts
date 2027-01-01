import { createHash } from 'node:crypto';
import {
  moodTrackCount,
  trackPageLimitMax,
  type MoodTracksQuery,
  type SearchTracksQuery,
  type StreamLink,
  type Track,
  type TrackPage,
  type TrendingGenre,
  type TrendingTracksQuery,
} from '@souniqo/contracts';
import { ApiException } from '../common/apiException.js';
import type { LogSink } from '../common/logSink.js';
import { withStorage } from '../common/storage.js';
import type {
  MusicProvider,
  ProviderTrackPage,
} from '../musicProviders/musicProvider.js';
import {
  ProviderUnavailableError,
  TrackUnavailableError,
} from '../musicProviders/musicProviderErrors.js';
import type { CatalogSettings } from './catalogSettings.js';
import {
  invalidCursor,
  invalidSearchText,
  trackNotFound,
  trackUnavailable,
  upstreamUnavailable,
} from './catalogErrors.js';
import { toPublicTrack } from './catalogMappers.js';
import { decodeCursor, encodeCursor } from './cursor.js';
import { isMusic } from './musicGenres.js';
import { pickVaried } from './pickVaried.js';
import type { PageCache } from './resultCache.js';
import { SingleFlight } from './singleFlight.js';
import {
  isMetadataStale,
  type TrackRow,
  type TrackStore,
} from './trackStore.js';

export interface CatalogDeps {
  provider: MusicProvider;
  cache: PageCache;
  store: TrackStore;
  /** Milliseconds since 1970. */
  clock: () => number;
  log: LogSink;
  settings: CatalogSettings;
}

/** Which slice of the results a page covers. */
interface PageWindow {
  limit: number;
  offset: number;
}

/** How to get one kind of page, and how long a cached copy counts as fresh. */
interface PageKind {
  key: string;
  freshSeconds: number;
  request: PageWindow;
  fetch: () => Promise<ProviderTrackPage>;
}

const millisecondsPerSecond = 1000;

/** The same text in a different case, Unicode form or spacing is the same search. */
function normalizedSearchText(text: string): string {
  return text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function hashOf(...parts: (string | number)[]): string {
  return createHash('sha256')
    .update(JSON.stringify(parts))
    .digest('hex')
    .slice(0, 32);
}

export class CatalogService {
  private readonly flights = new SingleFlight<TrackPage>();

  constructor(private readonly deps: CatalogDeps) {}

  /** `freshSeconds`: how old a cached page may be. A caller that can live with older ones saves calls. */
  async search(
    query: SearchTracksQuery,
    freshSeconds = this.deps.settings.searchFreshSeconds,
  ): Promise<TrackPage> {
    const { limit } = query;
    const offset = this.offsetOf(query.cursor);
    const text = normalizedSearchText(query.q);
    if (text === '') {
      // The provider answers an empty search with results, so it must never be asked.
      throw invalidSearchText();
    }
    return this.page({
      key: `catalog:search:v1:${hashOf(text, limit, offset)}`,
      freshSeconds,
      request: { limit, offset },
      fetch: () => this.deps.provider.searchTracks(text, { limit, offset }),
    });
  }

  async trending(
    query: TrendingTracksQuery,
    freshSeconds = this.deps.settings.trendingFreshSeconds,
  ): Promise<TrackPage> {
    const { limit, genre } = query;
    const offset = this.offsetOf(query.cursor);
    return this.page({
      key: `catalog:trending:v1:${genre ?? 'all'}:${offset}:${limit}`,
      freshSeconds,
      request: { limit, offset },
      fetch: () => this.deps.provider.getTrending({ genre, limit, offset }),
    });
  }

  /** One row of well-known songs with a mood. More are asked for than shown, as some are left out. */
  async byMood({
    mood,
    genre,
  }: MoodTracksQuery & { genre?: TrendingGenre }): Promise<TrackPage> {
    const { moodFreshSeconds, moodMaxDurationMs } = this.deps.settings;
    const request = { limit: trackPageLimitMax, offset: 0 };
    const { tracks } = await this.page({
      key: `catalog:mood:v1:${mood}:${genre ?? 'all'}`,
      freshSeconds: moodFreshSeconds,
      request,
      fetch: () => this.deps.provider.getByMood({ mood, genre, ...request }),
    });
    const songs = tracks.filter(
      (track) => isMusic(track) && track.durationMs <= moodMaxDurationMs,
    );
    return { tracks: pickVaried(songs, moodTrackCount), nextCursor: null };
  }

  async getTrack(id: string): Promise<Track> {
    const row = await this.storage(() => this.deps.store.findById(id));
    if (row === undefined) {
      throw trackNotFound();
    }
    const current = await this.refreshIfStale(row);
    if (!current.isStreamable) {
      throw trackUnavailable();
    }
    return toPublicTrack(current);
  }

  /** A play link. It is made fresh on every call and never stored or cached. */
  async resolveStream(id: string): Promise<StreamLink> {
    const row = await this.storage(() => this.deps.store.findById(id));
    if (row === undefined) {
      throw trackNotFound();
    }
    if (!row.isStreamable) {
      throw trackUnavailable();
    }
    try {
      const { url } = await this.deps.provider.resolveStream(
        row.providerTrackId,
      );
      const lifetimeMs =
        this.deps.settings.streamLinkLifetimeSeconds * millisecondsPerSecond;
      return {
        url,
        expiresAt: new Date(this.deps.clock() + lifetimeMs).toISOString(),
      };
    } catch (error) {
      if (error instanceof TrackUnavailableError) {
        await this.rememberUnplayable(row.id);
        throw trackUnavailable();
      }
      if (error instanceof ProviderUnavailableError) {
        throw upstreamUnavailable();
      }
      throw error;
    }
  }

  private offsetOf(cursor: string | undefined): number {
    if (cursor === undefined) {
      return 0;
    }
    const offset = decodeCursor(cursor, this.deps.settings.maxOffset);
    if (offset === undefined) {
      throw invalidCursor();
    }
    return offset;
  }

  /**
   * Serves a page from the cache while it is fresh. Otherwise it fetches a new one (sharing the
   * work with identical requests running right now). If that fails, an older cached copy is
   * better than an error.
   */
  private async page(kind: PageKind): Promise<TrackPage> {
    const { cache, log } = this.deps;
    const cached = await cache.read(kind.key);
    if (
      cached !== undefined &&
      cached.ageMs < kind.freshSeconds * millisecondsPerSecond
    ) {
      return cached.page;
    }
    try {
      return await this.flights.run(kind.key, async () => {
        const page = await this.buildPage(kind);
        await cache.write(kind.key, page);
        return page;
      });
    } catch (error) {
      if (cached !== undefined) {
        log.warn(
          `Serving an older page (${Math.round(cached.ageMs / millisecondsPerSecond)}s old) because a new one failed.`,
        );
        return cached.page;
      }
      throw this.asApiError(error);
    }
  }

  private async buildPage(kind: PageKind): Promise<TrackPage> {
    const providerPage = await kind.fetch();
    if (providerPage.skippedCount > 0) {
      this.deps.log.warn(
        `Skipped ${providerPage.skippedCount} malformed tracks from the music service.`,
      );
    }
    const rows = await this.storage(() =>
      this.deps.store.saveAll(providerPage.tracks),
    );
    const { limit, offset } = kind.request;
    const next = offset + providerPage.fetchedCount;
    return {
      tracks: rows.filter((row) => row.isStreamable).map(toPublicTrack),
      nextCursor:
        providerPage.fetchedCount >= limit &&
        next <= this.deps.settings.maxOffset
          ? encodeCursor(next)
          : null,
    };
  }

  /** A stored track that is due for a refresh is checked with the provider; if that fails we use what we have. */
  private async refreshIfStale(row: TrackRow): Promise<TrackRow> {
    const { clock, settings, provider, store, log } = this.deps;
    if (!isMetadataStale(row, clock(), settings.trackRefreshAfterMs)) {
      return row;
    }
    try {
      const latest = await provider.getTrack(row.providerTrackId);
      return await this.storage(() =>
        latest === undefined
          ? store.markUnplayable(row.id)
          : store.refresh(row.id, latest),
      );
    } catch (error) {
      if (
        error instanceof ProviderUnavailableError ||
        isStorageUnavailable(error)
      ) {
        log.warn('Could not refresh a track; using the stored copy.');
        return row;
      }
      throw error;
    }
  }

  private async rememberUnplayable(id: string): Promise<void> {
    try {
      await this.deps.store.markUnplayable(id);
    } catch {
      this.deps.log.warn('Could not remember that a track is unplayable.');
    }
  }

  /** Turns a database that cannot be reached into our own 503. */
  private storage<Value>(work: () => Promise<Value>): Promise<Value> {
    return withStorage(work);
  }

  private asApiError(error: unknown): unknown {
    if (error instanceof ProviderUnavailableError) {
      return upstreamUnavailable();
    }
    return error;
  }
}

/** True for the 503 we raise when the database cannot be reached. */
function isStorageUnavailable(error: unknown): boolean {
  return error instanceof ApiException && error.code === 'SERVICE_UNAVAILABLE';
}
