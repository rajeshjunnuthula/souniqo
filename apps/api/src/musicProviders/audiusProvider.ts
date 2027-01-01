import { MusicProvider as ProviderId } from '@souniqo/database';
import { z } from 'zod';
import type { AudiusHttp, QueryParams } from './audiusHttp.js';
import { normalizeAudiusTrack, normalizeAudiusTracks } from './audiusTrack.js';
import type { MusicMood } from '@souniqo/contracts';
import type {
  MoodRequest,
  MusicProvider,
  PageRequest,
  ProviderTrack,
  ProviderTrackPage,
  StreamResolution,
  TrendingRequest,
} from './musicProvider.js';
import {
  ProviderUnavailableError,
  TrackUnavailableError,
} from './musicProviderErrors.js';
import { acceptablePlayAddress } from './playAddress.js';

const paths = {
  search: '/v1/tracks/search',
  trending: '/v1/tracks/trending',
  track: (id: string): string => `/v1/tracks/${id}`,
  stream: (id: string): string => `/v1/tracks/${id}/stream`,
} as const;

/**
 * Audius labels songs with one of about 25 moods. One label for each of ours: a second one filled
 * the lists with songs that did not fit (measured on 1 Jan 2027).
 */
const moodLabels: Record<MusicMood, string> = {
  sad: 'Melancholy',
  romantic: 'Romantic',
  happy: 'Upbeat',
  calm: 'Peaceful',
  party: 'Energizing',
  angry: 'Aggressive',
};

/** Audius says 400 for an id it does not know, so these all mean "no such track". */
const noSuchTrackStatuses: readonly number[] = [400, 404, 410];
/** For a track we already hold: these mean it was removed or locked since. */
const unplayableStatuses: readonly number[] = [400, 403, 404, 410];

// Ids come from Audius answers and from our database, but they end up in a URL path, so they
// are checked before use. This also rules out "../" and other path tricks.
const providerTrackIdPattern = /^[A-Za-z0-9_-]{1,64}$/;

const listAnswerSchema = z.object({ data: z.array(z.unknown()) });
const trackAnswerSchema = z.object({ data: z.unknown() });

function isValidTrackId(id: string): boolean {
  return providerTrackIdPattern.test(id);
}

/** The Audius adapter: asks api.audius.co and answers in our own types. */
export class AudiusProvider implements MusicProvider {
  readonly id = ProviderId.audius;

  constructor(private readonly http: AudiusHttp) {}

  searchTracks(query: string, page: PageRequest): Promise<ProviderTrackPage> {
    return this.listTracks(paths.search, { query, ...pageParams(page) });
  }

  getTrending(request: TrendingRequest): Promise<ProviderTrackPage> {
    return this.listTracks(paths.trending, {
      genre: request.genre,
      ...pageParams(request),
    });
  }

  getByMood(request: MoodRequest): Promise<ProviderTrackPage> {
    return this.listTracks(paths.search, {
      // Without a query Audius fails; with an empty one it lists everything with the label.
      query: '',
      mood: moodLabels[request.mood],
      genre: request.genre,
      sort_method: 'popular',
      ...pageParams(request),
    });
  }

  async getTrack(providerTrackId: string): Promise<ProviderTrack | undefined> {
    if (!isValidTrackId(providerTrackId)) {
      return undefined;
    }
    const outcome = await this.http.getJson(paths.track(providerTrackId));
    if (outcome.kind === 'rejected') {
      if (noSuchTrackStatuses.includes(outcome.status)) {
        return undefined;
      }
      throw new ProviderUnavailableError(
        `The music service refused the request (${outcome.status}).`,
      );
    }
    const answer = trackAnswerSchema.safeParse(outcome.body);
    if (!answer.success) {
      throw new ProviderUnavailableError(
        'The music service sent an unexpected answer.',
      );
    }
    const result = normalizeAudiusTrack(answer.data.data);
    return result.status === 'ok' ? result.track : undefined;
  }

  async resolveStream(providerTrackId: string): Promise<StreamResolution> {
    if (!isValidTrackId(providerTrackId)) {
      throw new TrackUnavailableError('Not a valid track id.');
    }
    const outcome = await this.http.getRedirect(paths.stream(providerTrackId));
    if (outcome.kind === 'rejected') {
      if (unplayableStatuses.includes(outcome.status)) {
        throw new TrackUnavailableError('The track cannot be played.');
      }
      throw new ProviderUnavailableError(
        `The music service refused the request (${outcome.status}).`,
      );
    }
    const url = acceptablePlayAddress(outcome.location, outcome.requestUrl);
    if (url === undefined) {
      throw new ProviderUnavailableError(
        'The music service sent an unusable play address.',
      );
    }
    return { url };
  }

  private async listTracks(
    path: string,
    params: QueryParams,
  ): Promise<ProviderTrackPage> {
    const outcome = await this.http.getJson(path, params);
    if (outcome.kind === 'rejected') {
      // Our own request was refused (not an unknown track): that is a problem on one side or
      // the other that retrying will not fix, so it is reported like any other failure.
      throw new ProviderUnavailableError(
        `The music service refused the request (${outcome.status}).`,
      );
    }
    const answer = listAnswerSchema.safeParse(outcome.body);
    if (!answer.success) {
      throw new ProviderUnavailableError(
        'The music service sent an unexpected answer.',
      );
    }
    const { tracks, skippedCount } = normalizeAudiusTracks(answer.data.data);
    return { tracks, fetchedCount: answer.data.data.length, skippedCount };
  }
}

function pageParams(page: PageRequest): QueryParams {
  return { limit: page.limit, offset: page.offset };
}
