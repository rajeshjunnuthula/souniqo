import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { PrismaClient } from '@souniqo/database';
import {
  getTestDatabaseUrl,
  testDatabaseName,
} from '@souniqo/database/testing';
import { vi } from 'vitest';
import { AppModule } from '../../src/appModule.js';
import { configureApp } from '../../src/configureApp.js';
import type { Env } from '../../src/env.js';
import type { SearchInterpreter } from '../../src/aiSearch/interpretation.js';
import type { KeyValueStore } from '../../src/catalog/keyValueStore.js';
import {
  keyValueStoreToken,
  musicProviderToken,
  prismaToken,
  redisToken,
  searchInterpreterToken,
} from '../../src/infra/tokens.js';
import type { MusicProvider } from '../../src/musicProviders/musicProvider.js';
import { makeTestEnv } from './testEnv.js';

/** The HTTP server of a Nest app, typed (getHttpServer() itself returns `any`). */
export function serverOf(app: INestApplication): Server {
  return app.getHttpServer() as Server;
}

export interface TestApp {
  app: INestApplication;
  env: Env;
  prisma: PrismaClient;
  server: Server;
  close(): Promise<void>;
}

/** Stand-ins for the music service and the catalog's Redis, so no test calls the internet. */
export interface CatalogFakes {
  musicProvider?: MusicProvider;
  keyValueStore?: KeyValueStore;
  searchInterpreter?: SearchInterpreter;
  /** What the health check and shutdown talk to; pass one that fails to simulate a Redis outage. */
  redis?: { ping: () => Promise<unknown>; quit: () => Promise<unknown> };
}

/**
 * The real application (real Postgres, real guards, real cookies) with only Redis faked.
 * `API_PUBLIC_PATH` is empty so cookie paths are /v1/auth, matching the paths the tests call.
 */
export async function createTestApp(
  overrides: Record<string, string> = {},
  catalogFakes: CatalogFakes = {},
): Promise<TestApp> {
  const env = makeTestEnv({
    DATABASE_URL: getTestDatabaseUrl(),
    API_PUBLIC_PATH: '',
    // Most tests make many logins within seconds; the rate-limit tests switch this on.
    RATE_LIMIT_ENABLED: 'false',
    ...overrides,
  });
  // These tests delete rows: refuse to run against anything but the test database.
  if (new URL(env.DATABASE_URL).pathname !== `/${testDatabaseName}`) {
    throw new Error(`Refusing to run e2e tests against ${env.DATABASE_URL}`);
  }
  const redis = catalogFakes.redis ?? {
    ping: vi.fn().mockResolvedValue('PONG'),
    quit: vi.fn().mockResolvedValue('OK'),
  };
  let builder = Test.createTestingModule({
    imports: [AppModule.register(env)],
  })
    .overrideProvider(redisToken)
    .useValue(redis);
  if (catalogFakes.musicProvider !== undefined) {
    builder = builder
      .overrideProvider(musicProviderToken)
      .useValue(catalogFakes.musicProvider);
  }
  if (catalogFakes.keyValueStore !== undefined) {
    builder = builder
      .overrideProvider(keyValueStoreToken)
      .useValue(catalogFakes.keyValueStore);
  }
  if (catalogFakes.searchInterpreter !== undefined) {
    builder = builder
      .overrideProvider(searchInterpreterToken)
      .useValue(catalogFakes.searchInterpreter);
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app, env);
  await app.init();
  return {
    app,
    env,
    prisma: app.get<PrismaClient>(prismaToken, { strict: false }),
    server: serverOf(app),
    close: () => app.close(),
  };
}

export async function resetAuthTables(prisma: PrismaClient): Promise<void> {
  await prisma.userSession.deleteMany();
  await prisma.user.deleteMany();
}
