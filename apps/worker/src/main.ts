import 'reflect-metadata';
import { Logger, type LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { loadEnv, type Env } from './env.js';
import { WorkerModule } from './workerModule.js';

const logLevels: Record<Env['LOG_LEVEL'], LogLevel[]> = {
  error: ['error'],
  warn: ['error', 'warn'],
  info: ['error', 'warn', 'log'],
  debug: ['error', 'warn', 'log', 'debug'],
};

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  // An application context has no HTTP server: it just runs providers.
  const app = await NestFactory.createApplicationContext(
    WorkerModule.register(env),
    { logger: logLevels[env.LOG_LEVEL] },
  );
  app.enableShutdownHooks();
}

bootstrap().catch((error: unknown) => {
  new Logger('Bootstrap').error(
    error instanceof Error ? error.message : String(error),
  );
  process.exit(1);
});
