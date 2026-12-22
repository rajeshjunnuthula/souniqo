import { createPrismaClient, type PrismaClient } from '@souniqo/database';
import {
  getTestDatabaseUrl,
  testDatabaseName,
} from '@souniqo/database/testing';
import { Redis } from 'ioredis';

/** Redis database 15 is used only by tests; development uses database 0. */
const testRedisUrl = 'redis://127.0.0.1:6379/15';

/** A Prisma client on the test database. Refuses to connect to anything else (these tests delete rows). */
export function connectTestPrisma(): PrismaClient {
  const url = getTestDatabaseUrl();
  if (new URL(url).pathname !== `/${testDatabaseName}`) {
    throw new Error(`Refusing to run catalog tests against ${url}`);
  }
  return createPrismaClient(url);
}

/** A Redis client on the tests' own database. Refuses anything but database 15. */
export function connectTestRedis(url: string = testRedisUrl): Redis {
  if (new URL(url).pathname !== '/15') {
    throw new Error(`Refusing to run catalog tests against ${url}`);
  }
  const redis = new Redis(url, {
    maxRetriesPerRequest: 1,
    retryStrategy: () => null,
  });
  redis.on('error', () => undefined);
  return redis;
}

/** A Redis client that cannot connect, set up the same way the app sets up its own. */
export function connectUnreachableRedis(): Redis {
  const redis = new Redis('redis://127.0.0.1:1/15', {
    maxRetriesPerRequest: 1,
    retryStrategy: (attempt) => Math.min(attempt * 200, 2000),
  });
  redis.on('error', () => undefined);
  return redis;
}
