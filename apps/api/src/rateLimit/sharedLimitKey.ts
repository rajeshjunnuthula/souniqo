import { createHash } from 'node:crypto';
import type { ExecutionContext } from '@nestjs/common';

/** Counters under this prefix are counted in Redis, for every copy of the API together. */
export const sharedKeyPrefix = 'rateLimit:shared:';

/**
 * One counter per route, limiter and visitor. Hashed, so no address is stored in Redis.
 * Give it to a limit as `generateKey` to share that limit between copies of the API.
 */
export function sharedLimitKey(
  context: ExecutionContext,
  tracker: string,
  throttlerName: string,
): string {
  const parts = [
    context.getClass().name,
    context.getHandler().name,
    throttlerName,
    tracker,
  ];
  const hash = createHash('sha256').update(parts.join('|')).digest('hex');
  return `${sharedKeyPrefix}${hash}`;
}
