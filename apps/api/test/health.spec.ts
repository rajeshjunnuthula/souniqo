import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { healthReadySchema } from '@souniqo/contracts';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/appModule.js';
import { configureApp } from '../src/configureApp.js';
import { parseEnv } from '../src/env.js';
import { prismaToken, redisToken } from '../src/infra/tokens.js';
import { serverOf } from './support/testApp.js';

const env = parseEnv({
  JWT_ACCESS_SECRET: 'x'.repeat(40),
  WEB_ORIGIN: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/db',
  REDIS_URL: 'redis://127.0.0.1:6379',
});

async function createApp(deps: { postgresUp: boolean; redisUp: boolean }) {
  const pool = {
    $queryRaw: deps.postgresUp
      ? vi.fn().mockResolvedValue({})
      : vi.fn().mockRejectedValue(new Error('down')),
    $disconnect: vi.fn().mockResolvedValue(undefined),
  };
  const redis = {
    ping: deps.redisUp
      ? vi.fn().mockResolvedValue('PONG')
      : vi.fn().mockRejectedValue(new Error('down')),
    quit: vi.fn().mockResolvedValue('OK'),
  };
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.register(env)],
  })
    .overrideProvider(prismaToken)
    .useValue(pool)
    .overrideProvider(redisToken)
    .useValue(redis)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app, env);
  await app.init();
  return app;
}

describe('health endpoints (e2e)', () => {
  let app: INestApplication;

  afterEach(async () => {
    await app.close();
  });

  describe('with all dependencies up', () => {
    beforeEach(async () => {
      app = await createApp({ postgresUp: true, redisUp: true });
    });

    it('GET /health/live answers 200', async () => {
      const res = await request(serverOf(app)).get('/health/live');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: 'ok' });
    });

    it('GET /health/ready answers 200 with a contract-valid body', async () => {
      const res = await request(serverOf(app)).get('/health/ready');
      expect(res.status).toBe(200);
      expect(healthReadySchema.parse(res.body)).toEqual({
        status: 'ok',
        checks: { postgres: 'up', redis: 'up' },
      });
    });
  });

  describe('with Redis down', () => {
    beforeEach(async () => {
      app = await createApp({ postgresUp: true, redisUp: false });
    });

    it('GET /health/live still answers 200', async () => {
      const res = await request(serverOf(app)).get('/health/live');
      expect(res.status).toBe(200);
    });

    it('GET /health/ready answers 503 and names the failing dependency', async () => {
      const res = await request(serverOf(app)).get('/health/ready');
      expect(res.status).toBe(503);
      expect(healthReadySchema.parse(res.body)).toEqual({
        status: 'unavailable',
        checks: { postgres: 'up', redis: 'down' },
      });
    });
  });
});
