import { Logger, Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalogModule.js';
import { CatalogService } from '../catalog/catalogService.js';
import type { KeyValueStore } from '../catalog/keyValueStore.js';
import type { Env } from '../env.js';
import {
  envToken,
  keyValueStoreToken,
  searchInterpreterToken,
} from '../infra/tokens.js';
import { CircuitBreaker } from '../musicProviders/circuitBreaker.js';
import { AiSearchController } from './aiSearchController.js';
import { AiSearchQuota } from './aiSearchQuota.js';
import { AiSearchService } from './aiSearchService.js';
import { aiSearchSettings } from './aiSearchSettings.js';
import { GeminiInterpreter } from './geminiInterpreter.js';
import type { SearchInterpreter } from './interpretation.js';
import { InterpretationCache } from './interpretationCache.js';

const logger = new Logger('AiSearch');

@Module({
  imports: [CatalogModule],
  controllers: [AiSearchController],
  providers: [
    {
      provide: searchInterpreterToken,
      inject: [envToken],
      useFactory: (env: Env): SearchInterpreter | undefined =>
        env.GEMINI_API_KEY === undefined
          ? undefined
          : new GeminiInterpreter({
              apiKey: env.GEMINI_API_KEY,
              model: env.GEMINI_MODEL,
              fetchImpl: (url, init) => fetch(url, init),
            }),
    },
    {
      provide: AiSearchService,
      inject: [
        envToken,
        searchInterpreterToken,
        CatalogService,
        keyValueStoreToken,
      ],
      useFactory: (
        env: Env,
        interpreter: SearchInterpreter | undefined,
        catalog: CatalogService,
        store: KeyValueStore,
      ): AiSearchService => {
        const now = (): number => Date.now();
        return new AiSearchService({
          interpreter,
          catalog,
          cache: new InterpretationCache(store, env.GEMINI_MODEL, logger),
          quota: new AiSearchQuota(store, now, {
            perPerson: env.AI_SEARCHES_PER_PERSON_PER_DAY,
            total: env.AI_SEARCHES_PER_DAY,
          }),
          breaker: new CircuitBreaker(aiSearchSettings.breaker, now),
          log: logger,
        });
      },
    },
  ],
})
export class AiSearchModule {}
