import { Logger, Module } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import type { PrismaClient } from '@souniqo/database';
import type { Redis } from 'ioredis';
import type { Env } from '../env.js';
import {
  envToken,
  keyValueStoreToken,
  musicProviderToken,
  prismaToken,
  rateLimitStorageToken,
  redisToken,
} from '../infra/tokens.js';
import { AudiusHttpClient } from '../musicProviders/audiusHttpClient.js';
import { defaultAudiusClientSettings } from '../musicProviders/audiusHttpClient.js';
import { AudiusProvider } from '../musicProviders/audiusProvider.js';
import { BudgetedMusicProvider } from '../musicProviders/budgetedMusicProvider.js';
import { CircuitBreaker } from '../musicProviders/circuitBreaker.js';
import { MonthlyRequestBudget } from '../musicProviders/monthlyRequestBudget.js';
import type { MusicProvider } from '../musicProviders/musicProvider.js';
import { RequestPacer } from '../musicProviders/requestPacer.js';
import { rateLimits } from '../rateLimit/rateLimits.js';
import { UserRateLimiter } from '../rateLimit/userRateLimiter.js';
import { CatalogController } from './catalogController.js';
import { CatalogService } from './catalogService.js';
import { defaultCatalogSettings } from './catalogSettings.js';
import { searchLimiterToken } from './catalogTokens.js';
import { RedisKeyValueStore, type KeyValueStore } from './keyValueStore.js';
import { ResultCache } from './resultCache.js';
import { PrismaTrackStore } from './trackStore.js';

/** A Redis call that takes longer than this is given up on, so a Redis problem never hangs a request. */
const redisTimeoutMs = 250;
const providerName = 'audius';
const daySeconds = 24 * 60 * 60;
const monthCounterTtlSeconds = 35 * daySeconds;

const breakerSettings = { failureThreshold: 5, openMs: 30_000 };
const pacerSettings = { maxRequestsPerSecond: 8, maxWaitMs: 1000 };
const budgetFractions = { warnFraction: 0.8, optionalStopFraction: 0.95 };

const logger = new Logger('Catalog');

function createProvider(env: Env, store: KeyValueStore): MusicProvider {
  const now = (): number => Date.now();
  const sleep = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  const http = new AudiusHttpClient(
    { ...defaultAudiusClientSettings, baseUrl: env.AUDIUS_API_URL },
    {
      fetchImpl: (url, init) => fetch(url, init),
      now,
      sleep,
      random: Math.random,
    },
    new CircuitBreaker(breakerSettings, now),
    new RequestPacer(pacerSettings, now, sleep),
  );
  return new BudgetedMusicProvider(
    new AudiusProvider(http),
    new MonthlyRequestBudget(store, now, {
      providerName,
      counterTtlSeconds: monthCounterTtlSeconds,
    }),
    { monthlyLimit: env.AUDIUS_MONTHLY_REQUEST_LIMIT, ...budgetFractions },
    logger,
  );
}

@Module({
  controllers: [CatalogController],
  providers: [
    {
      provide: keyValueStoreToken,
      inject: [redisToken],
      useFactory: (redis: Redis): KeyValueStore =>
        new RedisKeyValueStore(redis, redisTimeoutMs),
    },
    {
      provide: musicProviderToken,
      inject: [envToken, keyValueStoreToken],
      useFactory: createProvider,
    },
    {
      provide: searchLimiterToken,
      inject: [envToken, rateLimitStorageToken],
      useFactory: (env: Env, storage: ThrottlerStorage): UserRateLimiter =>
        new UserRateLimiter(
          rateLimits.catalogSearchPerUser,
          storage,
          env.RATE_LIMIT_ENABLED,
        ),
    },
    {
      provide: CatalogService,
      inject: [musicProviderToken, keyValueStoreToken, prismaToken],
      useFactory: (
        provider: MusicProvider,
        store: KeyValueStore,
        prisma: PrismaClient,
      ): CatalogService => {
        const settings = defaultCatalogSettings;
        const now = (): number => Date.now();
        return new CatalogService({
          provider,
          cache: new ResultCache(store, now, settings.staleKeepSeconds, logger),
          store: new PrismaTrackStore(
            prisma,
            now,
            settings.trackRefreshAfterMs,
          ),
          clock: now,
          log: logger,
          settings,
        });
      },
    },
  ],
  // Recommendations and AI search use the same pages, cache and per-person search limit.
  exports: [CatalogService, keyValueStoreToken, searchLimiterToken],
})
export class CatalogModule {}
