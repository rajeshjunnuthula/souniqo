import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getTestDatabaseUrl,
  prepareTestDatabase,
} from '../src/testing/index.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('prepareTestDatabase', () => {
  it('never migrates the database in DIRECT_URL, which may be a live one', async () => {
    // Nothing listens here, so using this address would fail.
    vi.stubEnv('DIRECT_URL', 'postgresql://u:p@127.0.0.1:1/live');
    await expect(prepareTestDatabase()).resolves.toBe(getTestDatabaseUrl());
  });
});
