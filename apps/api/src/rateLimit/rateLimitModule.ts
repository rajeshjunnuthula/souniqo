import { createHash } from 'node:crypto';
import {
  Global,
  Logger,
  Module,
  type DynamicModule,
  type ExecutionContext,
} from '@nestjs/common';
import {
  ThrottlerModule,
  ThrottlerStorageService,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import type { Redis } from 'ioredis';
import { AuthController } from '../auth/authController.js';
import type { Env } from '../env.js';
import { rateLimitStorageToken, redisToken } from '../infra/tokens.js';
import { loginPerEmailName, rateLimits } from './rateLimits.js';
import { SharedRateLimitStorage } from './sharedRateLimitStorage.js';

/** The email in a login body, normalized the same way the API normalizes it. */
function emailOf(body: unknown): string {
  if (
    typeof body === 'object' &&
    body !== null &&
    'email' in body &&
    typeof body.email === 'string'
  ) {
    return body.email.trim().toLowerCase();
  }
  return '';
}

/** The account a login attempt is aimed at, hashed so no email address sits in the limiter's counters. */
function emailTracker(req: Record<string, unknown>): string {
  const email = emailOf(req['body']);
  return email === ''
    ? `ip:${String(req['ip'])}`
    : `email:${createHash('sha256').update(email).digest('hex').slice(0, 32)}`;
}

/** Identifies the login handler itself, so URL tricks (trailing slash, letter case) cannot dodge it. */
function isLoginHandler(context: ExecutionContext): boolean {
  return (
    context.getClass() === AuthController &&
    context.getHandler() === AuthController.prototype.login
  );
}

/** A Redis count that takes longer than this is given up on, and the count in memory decides. */
const redisTimeoutMs = 250;

@Global()
@Module({
  providers: [
    {
      provide: rateLimitStorageToken,
      inject: [redisToken],
      useFactory: (redis: Redis): ThrottlerStorage =>
        new SharedRateLimitStorage({
          redis,
          local: new ThrottlerStorageService(),
          timeoutMs: redisTimeoutMs,
          now: () => Date.now(),
          log: new Logger('RateLimit'),
        }),
    },
  ],
  exports: [rateLimitStorageToken],
})
export class RateLimitStorageModule {}

export function rateLimitModule(env: Env): DynamicModule {
  const enabled = env.RATE_LIMIT_ENABLED;
  return ThrottlerModule.forRootAsync({
    imports: [RateLimitStorageModule],
    inject: [rateLimitStorageToken],
    useFactory: (storage: ThrottlerStorage) => ({
      storage,
      throttlers: [
        {
          name: 'default',
          ...rateLimits.general,
          skipIf: () => !enabled,
        },
        {
          name: loginPerEmailName,
          ...rateLimits.loginPerEmail,
          setHeaders: false,
          skipIf: (context) => !enabled || !isLoginHandler(context),
          getTracker: emailTracker,
        },
      ],
    }),
  });
}
