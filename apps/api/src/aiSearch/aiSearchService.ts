import {
  aiSearchTrackCount,
  moodOfSearch,
  searchQueryMaxLength,
  type AiSearchFallbackReason,
  type AiSearchResult,
  type MusicMood,
  type Track,
  type TrendingGenre,
} from '@souniqo/contracts';
import type { CatalogService } from '../catalog/catalogService.js';
import { isMusic } from '../catalog/musicGenres.js';
import { SingleFlight } from '../catalog/singleFlight.js';
import type { LogSink } from '../common/logSink.js';
import type { CircuitBreaker } from '../musicProviders/circuitBreaker.js';
import type { AiSearchQuota } from './aiSearchQuota.js';
import {
  InterpretationError,
  type Interpretation,
  type SearchInterpreter,
} from './interpretation.js';
import type { InterpretationCache } from './interpretationCache.js';
import { mixTracks } from './mixTracks.js';
import { namesArtist } from './namesArtist.js';
import { wordPairs } from './searchWords.js';

export interface AiSearchDeps {
  /** Undefined when no key is set: every search is then a normal one. */
  interpreter: SearchInterpreter | undefined;
  catalog: Pick<CatalogService, 'search' | 'trending' | 'byMood'>;
  cache: Pick<InterpretationCache, 'read' | 'write'>;
  quota: Pick<AiSearchQuota, 'take'>;
  breaker: CircuitBreaker;
  log: LogSink;
}

type Meaning =
  | { kind: 'understood'; interpretation: Interpretation }
  | { kind: 'fallback'; reason: AiSearchFallbackReason };

const fallback = (reason: AiSearchFallbackReason): Meaning => ({
  kind: 'fallback',
  reason,
});

/**
 * Finds songs from a sentence. The AI only chooses what to search for; the songs come from the
 * catalogue, so it cannot make one up. Whenever it cannot help, a normal search answers instead.
 */
export class AiSearchService {
  private readonly flights = new SingleFlight<AiSearchResult>();

  constructor(private readonly deps: AiSearchDeps) {}

  /** Pressing search twice shares one answer, and costs one question. */
  search(userId: string, text: string): Promise<AiSearchResult> {
    return this.flights.run(`${userId}:${text}`, async () => {
      const meaning = await this.meaningOf(userId, text);
      if (meaning.kind === 'fallback') {
        return this.normalSearch(text, meaning.reason);
      }
      const { searches, mood } = meaning.interpretation;
      return searches.length === 0
        ? this.normalSearch(text, 'notMusic')
        : {
            source: 'ai',
            searches,
            mood,
            tracks: await this.songsFor(meaning.interpretation),
          };
    });
  }

  private async meaningOf(userId: string, text: string): Promise<Meaning> {
    const { interpreter, cache, quota, breaker, log } = this.deps;
    if (interpreter === undefined) {
      return fallback('unavailable');
    }
    const saved = await cache.read(text);
    if (saved !== undefined) {
      return { kind: 'understood', interpretation: saved };
    }
    // Before counting, so nobody loses a question to a service we already know is failing.
    if (!breaker.canAttempt()) {
      return fallback('unavailable');
    }
    const refusal = await quota.take(userId);
    if (refusal !== undefined) {
      breaker.recordNeutral();
      return fallback(refusal);
    }
    try {
      const interpretation = await interpreter.interpret(text);
      breaker.recordSuccess();
      await cache.write(text, interpretation);
      return { kind: 'understood', interpretation };
    } catch (error) {
      breaker.recordFailure();
      if (!(error instanceof InterpretationError)) {
        throw error;
      }
      log.warn(`AI search: ${error.message} Using normal search.`);
      return fallback('unavailable');
    }
  }

  /** The words as typed. When nothing matches all of them, a few of them at a time. */
  private async normalSearch(
    text: string,
    reason: AiSearchFallbackReason,
  ): Promise<AiSearchResult> {
    const { tracks } = await this.deps.catalog.search({
      q: text.slice(0, searchQueryMaxLength),
      limit: aiSearchTrackCount,
    });
    // "Sad songs" needs no AI to be understood.
    const mood = moodOfSearch(text);
    if (mood !== undefined) {
      const lists = [await this.popularWith(mood, null), tracks];
      return {
        source: 'normalSearch',
        reason,
        tracks: mixTracks(lists, aiSearchTrackCount),
      };
    }
    const canLoosen = tracks.length === 0 && reason !== 'notMusic';
    return {
      source: 'normalSearch',
      reason,
      tracks: canLoosen
        ? mixTracks(
            await this.searchAll(wordPairs(text)),
            aiSearchTrackCount,
            namesArtist([text]),
          )
        : tracks,
    };
  }

  private async songsFor({
    searches,
    genre,
    mood,
  }: Interpretation): Promise<Track[]> {
    const [found, withMood] = await Promise.all([
      this.searchAll(searches, !isMusic({ genre })),
      mood === null ? [] : this.popularWith(mood, genre),
    ]);
    const isWanted = namesArtist(searches);
    const songs = mixTracks([...found, withMood], aiSearchTrackCount, isWanted);
    if (songs.length >= aiSearchTrackCount || genre === null) {
      return songs;
    }
    const filled = [...songs, ...(await this.popularIn(genre))];
    return mixTracks([filled], aiSearchTrackCount, isWanted);
  }

  /**
   * The songs of several searches, a list for each. Podcasts turn up in searches for music, so they
   * are only kept when asked for. A search that fails is left out; only when all fail is it an error.
   */
  private async searchAll(
    searches: readonly string[],
    wantsSpokenWord = false,
  ): Promise<Track[][]> {
    const { catalog, log } = this.deps;
    const results = await Promise.allSettled(
      searches.map((q) => catalog.search({ q, limit: aiSearchTrackCount })),
    );
    const failed = results.filter((result) => result.status === 'rejected');
    const [firstFailure] = failed;
    if (firstFailure !== undefined) {
      if (failed.length === results.length) {
        throw firstFailure.reason;
      }
      log.warn(
        `AI search: ${failed.length} of ${results.length} searches failed.`,
      );
    }
    return results
      .filter((result) => result.status === 'fulfilled')
      .map((result) =>
        result.value.tracks.filter(
          (track) => wantsSpokenWord || isMusic(track),
        ),
      );
  }

  /** Fills up a short list. An extra, so a failure here only means a shorter list. */
  private async popularIn(genre: TrendingGenre): Promise<Track[]> {
    try {
      const limit = aiSearchTrackCount;
      return (await this.deps.catalog.trending({ genre, limit })).tracks;
    } catch {
      this.deps.log.warn('AI search: popular songs could not be loaded.');
      return [];
    }
  }

  /** An extra list beside the searches, so a failure here only means fewer songs. */
  private async popularWith(
    mood: MusicMood,
    genre: TrendingGenre | null,
  ): Promise<Track[]> {
    try {
      const { tracks } = await this.deps.catalog.byMood({
        mood,
        ...(genre === null ? {} : { genre }),
      });
      return tracks;
    } catch {
      this.deps.log.warn('AI search: songs for a mood could not be loaded.');
      return [];
    }
  }
}
