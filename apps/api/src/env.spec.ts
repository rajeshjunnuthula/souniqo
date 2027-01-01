import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.js';

const valid = {
  WEB_ORIGIN: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/db',
  REDIS_URL: 'redis://127.0.0.1:6379',
  JWT_ACCESS_SECRET: 'x'.repeat(40),
};

describe('parseEnv', () => {
  it('applies defaults for optional values', () => {
    const env = parseEnv(valid);
    expect(env.API_PORT).toBe(4000);
    expect(env.API_HOST).toBe('127.0.0.1');
    expect(env.APP_ENV).toBe('development');
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.ACCESS_TOKEN_TTL_SECONDS).toBe(900);
    expect(env.REFRESH_TOKEN_TTL_DAYS).toBe(30);
    expect(env.REFRESH_GRACE_SECONDS).toBe(10);
    expect(env.API_PUBLIC_PATH).toBe('/api');
    expect(env.TRUST_PROXY_HOPS).toBe(0);
  });

  describe('music service settings', () => {
    it('defaults to the public Audius address and a 500,000 calls a month', () => {
      const env = parseEnv(valid);
      expect(env.AUDIUS_API_URL).toBe('https://api.audius.co');
      expect(env.AUDIUS_MONTHLY_REQUEST_LIMIT).toBe(500_000);
    });

    it('keeps only the origin of the address', () => {
      expect(
        parseEnv({
          ...valid,
          AUDIUS_API_URL: 'https://discovery.example/some/path/?x=1',
        }).AUDIUS_API_URL,
      ).toBe('https://discovery.example');
    });

    it.each(['http://api.audius.co', 'ftp://api.audius.co', 'api.audius.co'])(
      'refuses the address %s (it must be https)',
      (address) => {
        expect(() =>
          parseEnv({ ...valid, AUDIUS_API_URL: address }),
        ).toThrowError(/AUDIUS_API_URL/);
      },
    );

    it.each(['999', '0', '-5', 'many', '100000001'])(
      'refuses the monthly limit %s',
      (limit) => {
        expect(() =>
          parseEnv({ ...valid, AUDIUS_MONTHLY_REQUEST_LIMIT: limit }),
        ).toThrowError(/AUDIUS_MONTHLY_REQUEST_LIMIT/);
      },
    );
  });

  describe('AI search settings', () => {
    it('is off without a key, with small daily limits', () => {
      const env = parseEnv(valid);
      expect(env.GEMINI_API_KEY).toBeUndefined();
      expect(env.GEMINI_MODEL).toBe('gemini-3.1-flash-lite');
      expect(env.AI_SEARCHES_PER_PERSON_PER_DAY).toBe(10);
      expect(env.AI_SEARCHES_PER_DAY).toBe(400);
    });

    it('treats an empty key as no key, and trims a real one', () => {
      const keyOf = (key: string): string | undefined =>
        parseEnv({ ...valid, GEMINI_API_KEY: key }).GEMINI_API_KEY;
      expect(keyOf('  ')).toBeUndefined();
      expect(keyOf(' abc ')).toBe('abc');
    });

    it.each(['../other', 'a/b', 'model?x=1', ''])(
      'refuses the model name "%s"',
      (model) => {
        expect(() => parseEnv({ ...valid, GEMINI_MODEL: model })).toThrowError(
          /GEMINI_MODEL/,
        );
      },
    );
  });

  it('coerces the port from a string', () => {
    expect(parseEnv({ ...valid, API_PORT: '4100' }).API_PORT).toBe(4100);
  });

  it('names every missing required variable', () => {
    expect(() => parseEnv({})).toThrowError(
      /WEB_ORIGIN[\s\S]*DATABASE_URL[\s\S]*REDIS_URL[\s\S]*JWT_ACCESS_SECRET/,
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

  describe('JWT_ACCESS_SECRET', () => {
    it('must be at least 32 characters', () => {
      expect(() =>
        parseEnv({ ...valid, JWT_ACCESS_SECRET: 'x'.repeat(31) }),
      ).toThrowError(/JWT_ACCESS_SECRET/);
      expect(
        parseEnv({ ...valid, JWT_ACCESS_SECRET: 'x'.repeat(32) })
          .JWT_ACCESS_SECRET,
      ).toHaveLength(32);
    });

    it('rejects the .env.example placeholder so it can never go live by accident', () => {
      expect(() =>
        parseEnv({
          ...valid,
          JWT_ACCESS_SECRET:
            'change-me-to-a-random-string-of-at-least-32-characters',
        }),
      ).toThrowError(/placeholder/);
    });
  });

  describe('token lifetimes', () => {
    it('accept sensible values', () => {
      const env = parseEnv({
        ...valid,
        ACCESS_TOKEN_TTL_SECONDS: '60',
        REFRESH_TOKEN_TTL_DAYS: '7',
        REFRESH_GRACE_SECONDS: '0',
      });
      expect([
        env.ACCESS_TOKEN_TTL_SECONDS,
        env.REFRESH_TOKEN_TTL_DAYS,
        env.REFRESH_GRACE_SECONDS,
      ]).toEqual([60, 7, 0]);
    });

    it.each([
      ['ACCESS_TOKEN_TTL_SECONDS', '4'],
      ['ACCESS_TOKEN_TTL_SECONDS', '3601'],
      ['REFRESH_TOKEN_TTL_DAYS', '0'],
      ['REFRESH_TOKEN_TTL_DAYS', '91'],
      ['REFRESH_GRACE_SECONDS', '61'],
    ])('reject %s=%s', (name, value) => {
      expect(() => parseEnv({ ...valid, [name]: value })).toThrowError(
        new RegExp(name),
      );
    });
  });

  describe('API_PUBLIC_PATH', () => {
    it.each(['', '/api', '/internal/api'])('accepts %j', (value) => {
      expect(
        parseEnv({ ...valid, API_PUBLIC_PATH: value }).API_PUBLIC_PATH,
      ).toBe(value);
    });

    it.each(['api', '/api/', '/API', '/a b', 'http://x'])(
      'rejects %j',
      (value) => {
        expect(() =>
          parseEnv({ ...valid, API_PUBLIC_PATH: value }),
        ).toThrowError(/API_PUBLIC_PATH/);
      },
    );
  });

  it('limits how many proxies can be trusted', () => {
    expect(parseEnv({ ...valid, TRUST_PROXY_HOPS: '1' }).TRUST_PROXY_HOPS).toBe(
      1,
    );
    expect(() => parseEnv({ ...valid, TRUST_PROXY_HOPS: '6' })).toThrowError(
      /TRUST_PROXY_HOPS/,
    );
  });

  describe('RATE_LIMIT_ENABLED', () => {
    it('is on by default', () => {
      expect(parseEnv(valid).RATE_LIMIT_ENABLED).toBe(true);
    });

    it('can be switched off outside production (for automated tests)', () => {
      expect(
        parseEnv({ ...valid, RATE_LIMIT_ENABLED: 'false' }).RATE_LIMIT_ENABLED,
      ).toBe(false);
      expect(
        parseEnv({ ...valid, APP_ENV: 'test', RATE_LIMIT_ENABLED: 'false' })
          .RATE_LIMIT_ENABLED,
      ).toBe(false);
    });

    it('cannot be switched off in production', () => {
      expect(() =>
        parseEnv({
          ...valid,
          APP_ENV: 'production',
          RATE_LIMIT_ENABLED: 'false',
        }),
      ).toThrowError(/RATE_LIMIT_ENABLED.*production/);
      expect(
        parseEnv({ ...valid, APP_ENV: 'production' }).RATE_LIMIT_ENABLED,
      ).toBe(true);
    });

    it('accepts only the words true and false (so "0" or "no" cannot silently mean something)', () => {
      expect(() =>
        parseEnv({ ...valid, RATE_LIMIT_ENABLED: '0' }),
      ).toThrowError(/RATE_LIMIT_ENABLED/);
      expect(() =>
        parseEnv({ ...valid, RATE_LIMIT_ENABLED: 'no' }),
      ).toThrowError(/RATE_LIMIT_ENABLED/);
    });
  });
});
