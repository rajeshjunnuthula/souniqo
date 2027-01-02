import {
  Global,
  Inject,
  Logger,
  Module,
  type DynamicModule,
  type OnModuleDestroy,
} from '@nestjs/common';
import { createPrismaClient } from '@souniqo/database';
import { attachDatabasePool } from '@vercel/functions';
import { Redis } from 'ioredis';
import type { Env } from '../env.js';
import { envToken, prismaToken, redisToken } from './tokens.js';

interface Closable {
  $disconnect?: () => Promise<void>;
  quit?: () => Promise<unknown>;
}

/** Database and Redis connections, shared by every module in the API. */
@Global()
@Module({})
export class InfraModule implements OnModuleDestroy {
  private readonly logger = new Logger(InfraModule.name);

  constructor(
    @Inject(prismaToken) private readonly prisma: Closable,
    @Inject(redisToken) private readonly redis: Closable,
  ) {}

  static forRoot(env: Env): DynamicModule {
    return {
      module: InfraModule,
      providers: [
        { provide: envToken, useValue: env },
        {
          provide: prismaToken,
          useFactory: () =>
            // Lets Vercel close idle connections before it pauses the app. Does nothing elsewhere.
            createPrismaClient(env.DATABASE_URL, attachDatabasePool),
        },
        {
          provide: redisToken,
          useFactory: () => {
            const redis = new Redis(env.REDIS_URL, {
              maxRetriesPerRequest: 1,
              retryStrategy: (attempt) => Math.min(attempt * 200, 2000),
            });
            // Connection errors are surfaced by /health/ready, not as crashes.
            redis.on('error', () => undefined);
            return redis;
          },
        },
      ],
      exports: [envToken, prismaToken, redisToken],
    };
  }

  async onModuleDestroy(): Promise<void> {
    const results = await Promise.allSettled([
      this.prisma.$disconnect?.(),
      this.redis.quit?.(),
    ]);
    for (const result of results) {
      if (result.status === 'rejected') {
        this.logger.warn(`Error while closing a connection: ${result.reason}`);
      }
    }
  }
}
