import { createHash } from 'node:crypto';
import type { ExecutionContext } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthController } from '../auth/authController.js';
import type { Env } from '../env.js';
import { loginPerEmailName, rateLimits } from './rateLimits.js';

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

/** The account a login attempt is aimed at, hashed so no email address sits in the limiter's memory. */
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

/** In-memory limits: right for a single API process (our free VM). Redis-backed limits come if we scale out. */
export function rateLimitModule(env: Env) {
  const enabled = env.RATE_LIMIT_ENABLED;
  return ThrottlerModule.forRoot({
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
  });
}
