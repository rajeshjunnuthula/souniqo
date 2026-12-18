import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.js';

const valid = {
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/db',
  REDIS_URL: 'redis://127.0.0.1:6379',
};

describe('parseEnv', () => {
  it('applies defaults for optional values', () => {
    const env = parseEnv(valid);
    expect(env.APP_ENV).toBe('development');
    expect(env.LOG_LEVEL).toBe('info');
  });

  it('names every missing required variable', () => {
    expect(() => parseEnv({})).toThrowError(/DATABASE_URL[\s\S]*REDIS_URL/);
  });

  it('rejects a Redis URL with the wrong scheme', () => {
    expect(() =>
      parseEnv({ ...valid, REDIS_URL: 'http://127.0.0.1:6379' }),
    ).toThrowError(/REDIS_URL/);
  });
});
