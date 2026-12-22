import 'reflect-metadata';
import { Logger, type LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './appModule.js';
import { configureApp } from './configureApp.js';
import { loadEnv, type Env } from './env.js';

const logLevels: Record<Env['LOG_LEVEL'], LogLevel[]> = {
  error: ['error'],
  warn: ['error', 'warn'],
  info: ['error', 'warn', 'log'],
  debug: ['error', 'warn', 'log', 'debug'],
};

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.register(env),
    {
      logger: logLevels[env.LOG_LEVEL],
    },
  );
  configureApp(app, env);
  if (env.APP_ENV === 'production' && env.TRUST_PROXY_HOPS === 0) {
    new Logger('Bootstrap').warn(
      'TRUST_PROXY_HOPS is 0: behind a proxy every visitor shares one rate-limit bucket. Set it to the number of proxies in front of the API.',
    );
  }
  await app.listen(env.API_PORT, env.API_HOST);
  new Logger('Bootstrap').log(
    `API listening on http://${env.API_HOST}:${env.API_PORT} (${env.APP_ENV})`,
  );
}

bootstrap().catch((error: unknown) => {
  // Configuration errors carry a readable message; avoid a noisy stack for them.
  new Logger('Bootstrap').error(
    error instanceof Error ? error.message : String(error),
  );
  process.exit(1);
});
