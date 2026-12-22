import { parseEnv, type Env } from '../../src/env.js';

export const testWebOrigin = 'http://localhost:3000';

/** A valid API environment for tests. Pass overrides to change individual settings. */
export function makeTestEnv(overrides: Record<string, string> = {}): Env {
  return parseEnv({
    WEB_ORIGIN: testWebOrigin,
    DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/db',
    REDIS_URL: 'redis://127.0.0.1:6379',
    JWT_ACCESS_SECRET: 'test-only-secret-'.padEnd(48, 'x'),
    ...overrides,
  });
}
