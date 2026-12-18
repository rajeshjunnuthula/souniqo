import 'reflect-metadata';
import { Logger, type LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './appModule.js';
import { loadEnv, type Env } from './env.js';

const logLevels: Record<Env['LOG_LEVEL'], LogLevel[]> = {
  error: ['error'],
  warn: ['error', 'warn'],
  info: ['error', 'warn', 'log'],
  debug: ['error', 'warn', 'log', 'debug'],
};

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = await NestFactory.create(AppModule.register(env), {
    logger: logLevels[env.LOG_LEVEL],
  });
  app.enableShutdownHooks();
  app.enableCors({ origin: env.WEB_ORIGIN, credentials: true });
  await app.listen(env.API_PORT, env.API_HOST);
  new Logger('Bootstrap').log(
    `API listening on http://${env.API_HOST}:${env.API_PORT} (${env.APP_ENV})`,
  );
}

bootstrap().catch((error: unknown) => {
  // Configuration errors carry a readable message; avoid a noisy stack for them.
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
