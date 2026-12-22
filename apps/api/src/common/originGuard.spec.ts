import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { makeTestEnv, testWebOrigin } from '../../test/support/testEnv.js';
import { ApiException } from './apiException.js';
import { OriginGuard } from './originGuard.js';

function contextFor(
  method: string,
  headers: Record<string, string> = {},
): ExecutionContext {
  const req = { method, get: (name: string) => headers[name.toLowerCase()] };
  return {
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

const guard = new OriginGuard(makeTestEnv());

describe('OriginGuard', () => {
  it.each(['GET', 'HEAD', 'OPTIONS'])(
    'lets %s through without an Origin',
    (method) => {
      expect(guard.canActivate(contextFor(method))).toBe(true);
    },
  );

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
    'lets %s through from our website',
    (method) => {
      expect(
        guard.canActivate(contextFor(method, { origin: testWebOrigin })),
      ).toBe(true);
    },
  );

  it.each([
    ['no Origin header', undefined],
    ['another site', 'https://evil.example'],
    ['same host, other port', 'http://localhost:3001'],
    ['same host, other scheme', 'https://localhost:3000'],
    ['a look-alike prefix', 'http://localhost:3000.evil.example'],
    ['the literal string null', 'null'],
  ])('refuses a POST with %s', (_label, origin) => {
    const headers: Record<string, string> =
      origin === undefined ? {} : { origin };
    try {
      guard.canActivate(contextFor('POST', headers));
      throw new Error('expected a 403');
    } catch (error) {
      expect(error).toBeInstanceOf(ApiException);
      expect((error as ApiException).getStatus()).toBe(403);
      expect((error as ApiException).code).toBe('FORBIDDEN_ORIGIN');
    }
  });

  it('treats a WEB_ORIGIN with a trailing slash or path as just its origin', () => {
    const lenient = new OriginGuard(
      makeTestEnv({ WEB_ORIGIN: 'http://localhost:3000/' }),
    );
    expect(
      lenient.canActivate(
        contextFor('POST', { origin: 'http://localhost:3000' }),
      ),
    ).toBe(true);
  });
});
