import type { Recommendations, Track } from '@souniqo/contracts';
import { Prisma } from '@souniqo/database';
import { describe, expect, it, vi } from 'vitest';
import { upstreamUnavailable } from '../catalog/catalogErrors.js';
import type { CatalogService } from '../catalog/catalogService.js';
import type { RecommendationCache } from './recommendationCache.js';
import { RecommendationService } from './recommendationService.js';
import { recommendationSettings } from './recommendationSettings.js';
import type { RecommendationStore } from './recommendationStore.js';
import type { TasteSignal } from './taste.js';

const now = Date.UTC(2027, 0, 1);

function song(id: string, changes: Partial<Track> = {}): Track {
  return {
    id,
    title: `Title ${id}`,
    artistName: `Artist ${id}`,
    albumName: null,
    artworkUrl: null,
    durationMs: 200_000,
    genre: null,
    ...changes,
  };
}
const likesAnaAndJazz: TasteSignal = {
  kind: 'liked',
  at: new Date(now),
  trackId: 'liked-song',
  artistName: 'Ana',
  genre: 'Jazz',
};
const idsOf = (value: Recommendations) => value.tracks.map((track) => track.id);

function setup(signals: TasteSignal[] = [], excludedIds: string[] = []) {
  const trending = vi.fn<CatalogService['trending']>((query) =>
    Promise.resolve({
      tracks:
        query.genre === undefined
          ? [song('hit')]
          : [song('jazz', { genre: query.genre })],
      nextCursor: null,
    }),
  );
  const search = vi.fn<CatalogService['search']>(() =>
    Promise.resolve({
      tracks: [
        song('ana', { artistName: 'Ana' }),
        song('tribute', { artistName: 'Ana Tribute' }),
      ],
      nextCursor: null,
    }),
  );
  const signalsOf = vi
    .fn<RecommendationStore['signals']>()
    .mockResolvedValue(signals);
  const excludedAmong = vi
    .fn<RecommendationStore['excludedAmong']>()
    .mockResolvedValue(new Set(excludedIds));
  const saved = new Map<string, Recommendations>();
  const cache: RecommendationCache = {
    read: (userId) => Promise.resolve(saved.get(userId)),
    write: (userId, value) => {
      saved.set(userId, value);
      return Promise.resolve();
    },
  };
  const logs: string[] = [];
  const log = (message: string): void => {
    logs.push(message);
  };
  const service = new RecommendationService({
    catalog: { trending, search },
    store: { signals: signalsOf, excludedAmong },
    cache,
    clock: () => now,
    log: { warn: log, error: log },
  });
  return { service, trending, search, signalsOf, excludedAmong, saved, logs };
}

describe('RecommendationService', () => {
  it('gives a newcomer what is trending, without searching, and does not keep it', async () => {
    const { service, trending, search, saved } = setup();
    const result = await service.forUser('alice');
    expect(result.basis).toBe('trending');
    expect(idsOf(result)).toEqual(['hit']);
    expect(trending).toHaveBeenCalledTimes(1);
    expect(search).not.toHaveBeenCalled();
    expect(saved.size).toBe(0);
  });

  it('uses favourite artists and genres, says why, and keeps the result', async () => {
    const { service, saved } = setup([likesAnaAndJazz]);
    const result = await service.forUser('alice');
    expect(result.basis).toBe('taste');
    expect(result.tracks.map((track) => [track.id, track.reason])).toEqual([
      ['ana', { kind: 'artist', artistName: 'Ana' }],
      ['jazz', { kind: 'genre', genre: 'Jazz' }],
      ['hit', { kind: 'trending' }],
    ]);
    expect(saved.get('alice')).toEqual(result);
  });

  it('asks for long-lived shared pages, which saves calls to the music service', async () => {
    const { service, trending, search } = setup([likesAnaAndJazz]);
    await service.forUser('alice');
    const limit = recommendationSettings.candidatesPerSource;
    const fresh = recommendationSettings.candidateFreshSeconds;
    expect(trending.mock.calls).toEqual([
      [{ limit }, fresh],
      [{ genre: 'Jazz', limit }, fresh],
    ]);
    expect(search.mock.calls).toEqual([[{ q: 'Ana', limit }, fresh]]);
  });

  it('asks the database about the right person and period', async () => {
    const { service, signalsOf, excludedAmong } = setup([likesAnaAndJazz]);
    await service.forUser('alice');
    expect(signalsOf.mock.calls).toEqual([
      ['alice', new Date(now - recommendationSettings.eventWindowMs)],
    ]);
    expect(excludedAmong.mock.calls).toEqual([
      [
        'alice',
        ['hit', 'jazz', 'ana'],
        new Date(now - recommendationSettings.justPlayedMs),
      ],
    ]);
  });

  it('leaves out what the database says to leave out', async () => {
    const { service } = setup([likesAnaAndJazz], ['jazz']);
    expect(idsOf(await service.forUser('alice'))).toEqual(['ana', 'hit']);
  });

  it('answers from the cache without any other work', async () => {
    const { service, signalsOf, trending } = setup([likesAnaAndJazz]);
    const first = await service.forUser('alice');
    expect(await service.forUser('alice')).toEqual(first);
    expect(signalsOf).toHaveBeenCalledTimes(1);
    expect(trending).toHaveBeenCalledTimes(2);
  });

  it('works a set out once for simultaneous requests, but separately per person', async () => {
    const { service, signalsOf } = setup([likesAnaAndJazz]);
    await Promise.all(
      ['alice', 'alice', 'bob'].map((userId) => service.forUser(userId)),
    );
    expect(signalsOf.mock.calls.map(([userId]) => userId).sort()).toEqual([
      'alice',
      'bob',
    ]);
  });

  it('carries on when one list fails, logs it, and does not keep the thinner result', async () => {
    const { service, search, saved, logs } = setup([likesAnaAndJazz]);
    search.mockRejectedValue(upstreamUnavailable());
    expect(idsOf(await service.forUser('alice'))).toEqual(['jazz', 'hit']);
    expect(saved.size).toBe(0);
    expect(logs).toEqual([
      'Recommendations: 1 of 3 lists could not be loaded.',
    ]);
  });

  it('fails with the real reason when no list could be loaded', async () => {
    const { service, trending } = setup();
    trending.mockRejectedValue(upstreamUnavailable());
    await expect(service.forUser('alice')).rejects.toMatchObject({
      code: 'UPSTREAM_UNAVAILABLE',
    });
  });

  it.each(['signalsOf', 'excludedAmong'] as const)(
    'answers 503 when the database is down (%s)',
    async (method) => {
      const parts = setup();
      parts[method].mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('down', {
          code: 'P1001',
          clientVersion: 'test',
        }),
      );
      await expect(parts.service.forUser('alice')).rejects.toMatchObject({
        code: 'SERVICE_UNAVAILABLE',
      });
    },
  );
});
