import type { KeyValueStore } from '../../src/catalog/keyValueStore.js';
import type {
  MoodRequest,
  MusicProvider,
  PageRequest,
  ProviderTrack,
  ProviderTrackPage,
  StreamResolution,
  TrendingRequest,
} from '../../src/musicProviders/musicProvider.js';
import {
  ProviderUnavailableError,
  TrackUnavailableError,
} from '../../src/musicProviders/musicProviderErrors.js';

/** What the fake does when the catalog asks it for something. */
export type FakeMode = 'working' | 'down' | 'trackGone';

/** A track as the provider layer hands it over, with a few fields to tell tracks apart. */
export function providerTrack(
  id: string,
  changes: Partial<ProviderTrack> = {},
): ProviderTrack {
  return {
    provider: 'audius',
    providerTrackId: id,
    title: `Song ${id}`,
    artistName: `Artist ${id}`,
    albumName: null,
    artworkUrl: `https://cdn.example/${id}.jpg`,
    durationMs: 215_000,
    genre: 'Electronic',
    isStreamable: true,
    ...changes,
  };
}

export const fakeStreamUrl = 'https://creator.example/signed/abc?sig=secret';

/** A music provider that answers from a list and counts the calls it gets. */
export class FakeMusicProvider implements MusicProvider {
  readonly id = 'audius';
  mode: FakeMode = 'working';
  tracks: ProviderTrack[] = [];
  moodTracks: ProviderTrack[] = [];
  readonly calls = {
    search: [] as { query: string; page: PageRequest }[],
    trending: [] as TrendingRequest[],
    mood: [] as MoodRequest[],
    track: [] as string[],
    stream: [] as string[],
  };

  searchTracks(query: string, page: PageRequest): Promise<ProviderTrackPage> {
    this.calls.search.push({ query, page });
    return this.page(page);
  }

  getTrending(request: TrendingRequest): Promise<ProviderTrackPage> {
    this.calls.trending.push(request);
    return this.page(request);
  }

  getByMood(request: MoodRequest): Promise<ProviderTrackPage> {
    this.calls.mood.push(request);
    return this.page(request, this.moodTracks);
  }

  getTrack(providerTrackId: string): Promise<ProviderTrack | undefined> {
    this.calls.track.push(providerTrackId);
    this.failIfDown();
    return Promise.resolve(
      this.tracks.find((track) => track.providerTrackId === providerTrackId),
    );
  }

  resolveStream(providerTrackId: string): Promise<StreamResolution> {
    this.calls.stream.push(providerTrackId);
    this.failIfDown();
    if (this.mode === 'trackGone') {
      return Promise.reject(new TrackUnavailableError());
    }
    return Promise.resolve({ url: fakeStreamUrl });
  }

  private page(
    request: PageRequest,
    tracks = this.tracks,
  ): Promise<ProviderTrackPage> {
    this.failIfDown();
    const slice = tracks.slice(request.offset, request.offset + request.limit);
    return Promise.resolve({
      tracks: slice,
      fetchedCount: slice.length,
      skippedCount: 0,
    });
  }

  private failIfDown(): void {
    if (this.mode === 'down') {
      throw new ProviderUnavailableError('The music service is down.');
    }
  }
}

/** A cache that lives in memory, with no expiry (tests never wait that long). */
export class MemoryKeyValueStore implements KeyValueStore {
  readonly values = new Map<string, string>();

  get(key: string): Promise<string | undefined> {
    return Promise.resolve(this.values.get(key));
  }

  set(key: string, value: string): Promise<void> {
    this.values.set(key, value);
    return Promise.resolve();
  }

  increment(key: string): Promise<number> {
    const next = Number(this.values.get(key) ?? '0') + 1;
    this.values.set(key, String(next));
    return Promise.resolve(next);
  }
}
