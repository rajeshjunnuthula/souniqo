import { Logger, Module } from '@nestjs/common';
import type { PrismaClient } from '@souniqo/database';
import { CatalogModule } from '../catalog/catalogModule.js';
import { CatalogService } from '../catalog/catalogService.js';
import type { KeyValueStore } from '../catalog/keyValueStore.js';
import { keyValueStoreToken, prismaToken } from '../infra/tokens.js';
import { RedisRecommendationCache } from './recommendationCache.js';
import { RecommendationController } from './recommendationController.js';
import { RecommendationService } from './recommendationService.js';
import { PrismaRecommendationStore } from './recommendationStore.js';

const logger = new Logger('Recommendations');

@Module({
  imports: [CatalogModule],
  controllers: [RecommendationController],
  providers: [
    {
      provide: RecommendationService,
      inject: [CatalogService, prismaToken, keyValueStoreToken],
      useFactory: (
        catalog: CatalogService,
        prisma: PrismaClient,
        keyValueStore: KeyValueStore,
      ): RecommendationService =>
        new RecommendationService({
          catalog,
          store: new PrismaRecommendationStore(prisma),
          cache: new RedisRecommendationCache(keyValueStore, logger),
          clock: () => Date.now(),
          log: logger,
        }),
    },
  ],
})
export class RecommendationModule {}
