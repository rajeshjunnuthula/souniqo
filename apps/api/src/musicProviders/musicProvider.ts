import type { MusicMood, Track } from '@souniqo/contracts';
import type { MusicProvider as ProviderId } from '@souniqo/database';

/** A track as our code sees it after a provider's data has been cleaned up. */
export type ProviderTrack = Pick<
  Track,
  'title' | 'artistName' | 'albumName' | 'artworkUrl' | 'durationMs' | 'genre'
> & {
  provider: ProviderId;
  providerTrackId: string;
  /** False when the provider says the track is removed, hidden or locked. */
  isStreamable: boolean;
};

export interface PageRequest {
  limit: number;
  offset: number;
}

export interface TrendingRequest extends PageRequest {
  genre?: string | undefined;
}

export interface MoodRequest extends PageRequest {
  mood: MusicMood;
  genre?: string | undefined;
}

export interface ProviderTrackPage {
  tracks: ProviderTrack[];
  /** How many items the provider sent, including ones we skipped: tells us if more may exist. */
  fetchedCount: number;
  /** Items dropped because they were malformed. */
  skippedCount: number;
}

export interface StreamResolution {
  /** A signed, expiring address. Hand it to the browser and forget it: never store or cache it. */
  url: string;
}

/**
 * Everything the app needs from a music source. The catalog depends on this, never on Audius
 * directly, so tests use a tiny fake and a second source stays possible.
 */
export interface MusicProvider {
  readonly id: ProviderId;
  searchTracks(query: string, page: PageRequest): Promise<ProviderTrackPage>;
  getTrending(request: TrendingRequest): Promise<ProviderTrackPage>;
  /** Songs labelled with a mood, most played first. */
  getByMood(request: MoodRequest): Promise<ProviderTrackPage>;
  /** Undefined when the provider does not know the track. */
  getTrack(providerTrackId: string): Promise<ProviderTrack | undefined>;
  resolveStream(providerTrackId: string): Promise<StreamResolution>;
}
