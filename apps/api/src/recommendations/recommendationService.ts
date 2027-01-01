import {
  recommendationCount,
  type Recommendations,
  type TrackPage,
} from '@souniqo/contracts';
import type { CatalogService } from '../catalog/catalogService.js';
import { SingleFlight } from '../catalog/singleFlight.js';
import type { LogSink } from '../common/logSink.js';
import { withStorage } from '../common/storage.js';
import {
  candidatesFromArtistSearch,
  candidatesFromTrending,
  rank,
  type Candidate,
} from './ranking.js';
import type { RecommendationCache } from './recommendationCache.js';
import { recommendationSettings } from './recommendationSettings.js';
import type { RecommendationStore } from './recommendationStore.js';
import { tasteOf, type Taste } from './taste.js';

export interface RecommendationDeps {
  catalog: Pick<CatalogService, 'search' | 'trending'>;
  store: RecommendationStore;
  cache: RecommendationCache;
  /** Milliseconds since 1970. */
  clock: () => number;
  log: LogSink;
}

interface Gathered {
  candidates: Candidate[];
  /** False when some lists could not be loaded, so the result is worth trying again soon. */
  isComplete: boolean;
}

/** Songs one person may like, worked out when asked for and kept for a while. */
export class RecommendationService {
  private readonly flights = new SingleFlight<Recommendations>();

  constructor(private readonly deps: RecommendationDeps) {}

  async forUser(userId: string): Promise<Recommendations> {
    const cached = await this.deps.cache.read(userId);
    return cached ?? this.flights.run(userId, () => this.build(userId));
  }

  private async build(userId: string): Promise<Recommendations> {
    const { store, cache, clock } = this.deps;
    const now = clock();
    const signals = await withStorage(() =>
      store.signals(
        userId,
        new Date(now - recommendationSettings.eventWindowMs),
      ),
    );
    const taste = tasteOf(signals, now);
    const { candidates, isComplete } = await this.gather(taste);
    const excluded = await withStorage(() =>
      store.excludedAmong(
        userId,
        [...new Set(candidates.map(({ track }) => track.id))],
        new Date(now - recommendationSettings.justPlayedMs),
      ),
    );
    const isKnown = taste.topArtists.length > 0 || taste.topGenres.length > 0;
    const result: Recommendations = {
      basis: isKnown ? 'taste' : 'trending',
      tracks: rank(
        candidates.filter(({ track }) => !excluded.has(track.id)),
        taste,
        recommendationCount,
      ),
    };
    // A newcomer's set is not kept, so their first likes show at once; nor is a half-loaded one.
    if (isKnown && isComplete) {
      await cache.write(userId, result);
    }
    return result;
  }

  /** Loads every list at once. One that fails is left out; only when all fail is it an error. */
  private async gather(taste: Taste): Promise<Gathered> {
    const { catalog, log } = this.deps;
    const limit = recommendationSettings.candidatesPerSource;
    const freshSeconds = recommendationSettings.candidateFreshSeconds;
    const trending = (page: TrackPage): Candidate[] =>
      candidatesFromTrending(page.tracks);

    const results = await Promise.allSettled([
      catalog.trending({ limit }, freshSeconds).then(trending),
      ...taste.topGenres.map((genre) =>
        catalog.trending({ genre, limit }, freshSeconds).then(trending),
      ),
      ...taste.topArtists.map((artistName) =>
        catalog
          .search({ q: artistName, limit }, freshSeconds)
          .then((page) => candidatesFromArtistSearch(page.tracks, artistName)),
      ),
    ]);
    const loaded = results.filter((result) => result.status === 'fulfilled');
    const failed = results.filter((result) => result.status === 'rejected');
    const [firstFailure] = failed;
    if (firstFailure !== undefined) {
      if (loaded.length === 0) {
        throw firstFailure.reason;
      }
      log.warn(
        `Recommendations: ${failed.length} of ${results.length} lists could not be loaded.`,
      );
    }
    return {
      candidates: loaded.flatMap((result) => result.value),
      isComplete: failed.length === 0,
    };
  }
}
