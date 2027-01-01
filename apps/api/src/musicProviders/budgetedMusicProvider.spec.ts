import { describe, expect, it, vi } from 'vitest';
import type { KeyValueStore } from '../catalog/keyValueStore.js';
import { BudgetedMusicProvider } from './budgetedMusicProvider.js';
import { MonthlyRequestBudget } from './monthlyRequestBudget.js';
import type { MusicProvider } from './musicProvider.js';
import { ProviderUnavailableError } from './musicProviderErrors.js';

const emptyPage = { tracks: [], fetchedCount: 0, skippedCount: 0 };

function innerProvider() {
  const searchTracks = vi
    .fn<MusicProvider['searchTracks']>()
    .mockResolvedValue(emptyPage);
  const getTrending = vi
    .fn<MusicProvider['getTrending']>()
    .mockResolvedValue(emptyPage);
  const getByMood = vi
    .fn<MusicProvider['getByMood']>()
    .mockResolvedValue(emptyPage);
  const getTrack = vi
    .fn<MusicProvider['getTrack']>()
    .mockResolvedValue(undefined);
  const resolveStream = vi
    .fn<MusicProvider['resolveStream']>()
    .mockResolvedValue({ url: 'https://cdn.example/x' });
  const provider: MusicProvider = {
    id: 'audius',
    searchTracks,
    getTrending,
    getByMood,
    getTrack,
    resolveStream,
  };
  return {
    provider,
    searchTracks,
    getTrending,
    getByMood,
    getTrack,
    resolveStream,
  };
}

/** A budget whose counter starts at `startAt` (the next call is startAt + 1). */
function setup(startAt: number, counterFails = false) {
  let count = startAt;
  const store: KeyValueStore = {
    get: () => Promise.resolve(undefined),
    set: () => Promise.resolve(),
    increment: () => {
      if (counterFails) {
        return Promise.reject(new Error('redis down'));
      }
      count += 1;
      return Promise.resolve(count);
    },
  };
  const logs: string[] = [];
  const inner = innerProvider();
  const provider = new BudgetedMusicProvider(
    inner.provider,
    new MonthlyRequestBudget(store, () => 0, {
      providerName: 'audius',
      counterTtlSeconds: 1,
    }),
    { monthlyLimit: 100, warnFraction: 0.8, optionalStopFraction: 0.95 },
    {
      warn: (message) => logs.push(`warn: ${message}`),
      error: (message) => logs.push(`error: ${message}`),
    },
  );
  return { provider, inner, logs };
}

async function refusedWithBudget(
  call: (p: BudgetedMusicProvider) => Promise<unknown>,
  startAt: number,
): Promise<boolean> {
  const { provider } = setup(startAt);
  try {
    await call(provider);
    return false;
  } catch (error) {
    return error instanceof ProviderUnavailableError;
  }
}

const calls = {
  search: (p: BudgetedMusicProvider) =>
    p.searchTracks('x', { limit: 1, offset: 0 }),
  trending: (p: BudgetedMusicProvider) =>
    p.getTrending({ limit: 1, offset: 0 }),
  mood: (p: BudgetedMusicProvider) =>
    p.getByMood({ mood: 'sad', limit: 1, offset: 0 }),
  track: (p: BudgetedMusicProvider) => p.getTrack('abc'),
  stream: (p: BudgetedMusicProvider) => p.resolveStream('abc'),
};

describe('BudgetedMusicProvider', () => {
  it('passes every call through while the month is young', async () => {
    const { provider, inner } = setup(0);
    await provider.searchTracks('x', { limit: 1, offset: 0 });
    await provider.getTrending({ limit: 1, offset: 0 });
    await provider.getTrack('abc');
    await provider.resolveStream('abc');
    expect(inner.searchTracks).toHaveBeenCalledTimes(1);
    expect(inner.getTrending).toHaveBeenCalledTimes(1);
    expect(inner.getTrack).toHaveBeenCalledTimes(1);
    expect(inner.resolveStream).toHaveBeenCalledTimes(1);
  });

  it('has the same id as the provider it wraps', () => {
    expect(setup(0).provider.id).toBe('audius');
  });

  it('refuses optional calls (trending, moods, track refresh) from 95% of the allowance', async () => {
    expect(await refusedWithBudget(calls.trending, 93)).toBe(false); // this is call 94
    expect(await refusedWithBudget(calls.trending, 94)).toBe(true); // call 95
    expect(await refusedWithBudget(calls.track, 94)).toBe(true);
    expect(await refusedWithBudget(calls.mood, 93)).toBe(false);
    expect(await refusedWithBudget(calls.mood, 94)).toBe(true);
    expect(await refusedWithBudget(calls.trending, 99)).toBe(true);
  });

  it('still allows search after 95%, until the whole allowance is used', async () => {
    expect(await refusedWithBudget(calls.search, 94)).toBe(false);
    expect(await refusedWithBudget(calls.search, 99)).toBe(false); // call 100: the last allowed
    expect(await refusedWithBudget(calls.search, 100)).toBe(true); // call 101
  });

  it('never refuses a play link', async () => {
    expect(await refusedWithBudget(calls.stream, 94)).toBe(false);
    expect(await refusedWithBudget(calls.stream, 500)).toBe(false);
  });

  it('does not call the provider for a refused call', async () => {
    const { provider, inner } = setup(94);
    await expect(
      provider.getTrending({ limit: 1, offset: 0 }),
    ).rejects.toBeInstanceOf(ProviderUnavailableError);
    expect(inner.getTrending).not.toHaveBeenCalled();
  });

  it('keeps working when the counter itself is broken', async () => {
    const { provider, inner } = setup(0, true);
    await provider.getTrending({ limit: 1, offset: 0 });
    await provider.searchTracks('x', { limit: 1, offset: 0 });
    expect(inner.getTrending).toHaveBeenCalledTimes(1);
    expect(inner.searchTracks).toHaveBeenCalledTimes(1);
  });

  it('logs each milestone once, on the call that crosses it', async () => {
    const { provider, logs } = setup(0);
    for (let i = 0; i < 100; i += 1) {
      await provider.resolveStream('abc');
    }
    expect(logs).toEqual([
      'warn: Music service: 80 of 100 monthly calls used.',
      'warn: Music service: optional calls are now refused for the rest of the month.',
      'error: Music service: the monthly allowance is used up.',
    ]);
  });

  it('passes the arguments through unchanged', async () => {
    const { provider, inner } = setup(0);
    await provider.searchTracks('lofi', { limit: 5, offset: 10 });
    await provider.getTrending({ genre: 'Jazz', limit: 5, offset: 0 });
    await provider.getTrack('abc');
    await provider.resolveStream('abc');
    expect(inner.searchTracks).toHaveBeenCalledWith('lofi', {
      limit: 5,
      offset: 10,
    });
    expect(inner.getTrending).toHaveBeenCalledWith({
      genre: 'Jazz',
      limit: 5,
      offset: 0,
    });
    expect(inner.getTrack).toHaveBeenCalledWith('abc');
    expect(inner.resolveStream).toHaveBeenCalledWith('abc');
  });
});
