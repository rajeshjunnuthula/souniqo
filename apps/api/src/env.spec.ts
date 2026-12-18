import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.js';

const valid = {
  WEB_ORIGIN: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/db',
  REDIS_URL: 'redis://127.0.0.1:6379',
};

describe('parseEnv', () => {
  it('applies defaults for optional values', () => {
    const env = parseEnv(valid);
    expect(env.API_PORT).toBe(4000);
    expect(env.API_HOST).toBe('127.0.0.1');
    expect(env.APP_ENV).toBe('development');
    expect(env.LOG_LEVEL).toBe('info');
  });

  it('coerces the port from a string', () => {
    expect(parseEnv({ ...valid, API_PORT: '4100' }).API_PORT).toBe(4100);
  });

  it('names every missing required variable', () => {
    expect(() => parseEnv({})).toThrowError(
      /WEB_ORIGIN[\s\S]*DATABASE_URL[\s\S]*REDIS_URL/,
    );
  });

  it('rejects a database URL that is not Postgres', () => {
    expect(() =>
      parseEnv({ ...valid, DATABASE_URL: 'mysql://u:p@h/db' }),
    ).toThrowError(/DATABASE_URL/);
  });

  it('rejects an out-of-range port', () => {
    expect(() => parseEnv({ ...valid, API_PORT: '70000' })).toThrowError(
      /API_PORT/,
    );
  });
});
