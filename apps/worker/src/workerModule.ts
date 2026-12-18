import { Module, type DynamicModule } from '@nestjs/common';
import { Redis } from 'ioredis';
import type { Env } from './env.js';
import { redisToken } from './tokens.js';
import { WorkerService } from './workerService.js';

@Module({})
export class WorkerModule {
  static register(env: Env): DynamicModule {
    return {
      module: WorkerModule,
      providers: [
        {
          provide: redisToken,
          useFactory: () => {
            const redis = new Redis(env.REDIS_URL, {
              maxRetriesPerRequest: 1,
              retryStrategy: (attempt) => Math.min(attempt * 200, 2000),
            });
            // Startup fails loudly through ping(); later errors are retried.
            redis.on('error', () => undefined);
            return redis;
          },
        },
        WorkerService,
      ],
    };
  }
}
