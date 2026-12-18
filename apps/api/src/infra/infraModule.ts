import {
  Global,
  Inject,
  Logger,
  Module,
  type DynamicModule,
  type OnModuleDestroy,
} from '@nestjs/common';
import { Redis } from 'ioredis';
import pg from 'pg';
import type { Env } from '../env.js';
import { envToken, pgPoolToken, redisToken } from './tokens.js';

/** Max Postgres connections held by this process. Keep the total across all processes small. */
const pgPoolMax = 5;

interface Closable {
  end?: () => Promise<void>;
  quit?: () => Promise<unknown>;
}

/** Database and Redis connections, shared by every module in the API. */
@Global()
@Module({})
export class InfraModule implements OnModuleDestroy {
  private readonly logger = new Logger(InfraModule.name);

  constructor(
    @Inject(pgPoolToken) private readonly pool: Closable,
    @Inject(redisToken) private readonly redis: Closable,
  ) {}

  static forRoot(env: Env): DynamicModule {
    return {
      module: InfraModule,
      providers: [
        { provide: envToken, useValue: env },
        {
          provide: pgPoolToken,
          useFactory: () => {
            const pool = new pg.Pool({
              connectionString: env.DATABASE_URL,
              max: pgPoolMax,
              connectionTimeoutMillis: 2000,
            });
            // An idle client can error when Postgres restarts; do not crash the process.
            pool.on('error', (error) =>
              new Logger('PostgresPool').warn(error.message),
            );
            return pool;
          },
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
      exports: [envToken, pgPoolToken, redisToken],
    };
  }

  async onModuleDestroy(): Promise<void> {
    const results = await Promise.allSettled([
      this.pool.end?.(),
      this.redis.quit?.(),
    ]);
    for (const result of results) {
      if (result.status === 'rejected') {
        this.logger.warn(`Error while closing a connection: ${result.reason}`);
      }
    }
  }
}
