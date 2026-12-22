import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { defined } from '../../test/support/defined.js';
import { makeTestEnv } from '../../test/support/testEnv.js';
import { ApiException } from '../common/apiException.js';
import { TokenService } from './tokenService.js';

const env = makeTestEnv();
const service = new TokenService(env);
const claims = {
  userId: '019b2c00-0000-7000-8000-0000000000aa',
  sessionId: '019b2c00-0000-7000-8000-0000000000bb',
};

const keyOf = (secret: string) => new TextEncoder().encode(secret);
const base64url = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');
const nowSeconds = () => Math.floor(Date.now() / 1000);

/** A token like ours, but built by hand so each test can break exactly one thing. */
function forge(
  options: {
    secret?: string;
    issuer?: string;
    audience?: string;
    exp?: number;
    sid?: string | null;
    sub?: string;
  } = {},
) {
  const jwt = new SignJWT(
    options.sid === null ? {} : { sid: options.sid ?? claims.sessionId },
  )
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(options.sub ?? claims.userId)
    .setIssuer(options.issuer ?? 'souniqo-api')
    .setAudience(options.audience ?? 'souniqo-web')
    .setIssuedAt(nowSeconds() - 10)
    .setExpirationTime(options.exp ?? nowSeconds() + 600);
  return jwt.sign(keyOf(options.secret ?? env.JWT_ACCESS_SECRET));
}

async function failureOf(token: string): Promise<ApiException> {
  try {
    await service.verifyAccessToken(token);
  } catch (error) {
    if (error instanceof ApiException) {
      return error;
    }
    throw error;
  }
  throw new Error('expected the token to be rejected');
}

describe('TokenService', () => {
  it('signs a token that verifies back to the same user and session', async () => {
    expect(
      await service.verifyAccessToken(await service.signAccessToken(claims)),
    ).toEqual(claims);
  });

  it('expires after the configured lifetime', async () => {
    const [, payload] = (await service.signAccessToken(claims)).split('.');
    const { exp, iat } = JSON.parse(
      Buffer.from(defined(payload), 'base64url').toString(),
    ) as { exp: number; iat: number };
    expect(exp - iat).toBe(env.ACCESS_TOKEN_TTL_SECONDS);
  });

  it('reports an expired token as ACCESS_TOKEN_EXPIRED (the client should refresh)', async () => {
    const error = await failureOf(await forge({ exp: nowSeconds() - 5 }));
    expect(error.getStatus()).toBe(401);
    expect(error.code).toBe('ACCESS_TOKEN_EXPIRED');
  });

  const rejected: [string, () => Promise<string>][] = [
    [
      'signed with a different secret',
      () => forge({ secret: 'another-secret-'.padEnd(48, 'y') }),
    ],
    ['from a different issuer', () => forge({ issuer: 'someone-else' })],
    ['for a different audience', () => forge({ audience: 'someone-else' })],
    ['without a session id', () => forge({ sid: null })],
  ];
  it.each(rejected)('rejects a token %s', async (_label, make) => {
    const error = await failureOf(await make());
    expect(error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects a token whose payload was edited after signing', async () => {
    const [header, , signature] = (await service.signAccessToken(claims)).split(
      '.',
    );
    const edited = base64url({
      sub: 'someone-else',
      sid: claims.sessionId,
      iss: 'souniqo-api',
      aud: 'souniqo-web',
      exp: nowSeconds() + 600,
    });
    expect((await failureOf(`${header}.${edited}.${signature}`)).code).toBe(
      'UNAUTHENTICATED',
    );
  });

  it('rejects an unsigned token with alg "none" (a classic forgery)', async () => {
    const unsigned = `${base64url({ alg: 'none', typ: 'JWT' })}.${base64url({ sub: claims.userId, sid: claims.sessionId, iss: 'souniqo-api', aud: 'souniqo-web', exp: nowSeconds() + 600 })}.`;
    expect((await failureOf(unsigned)).code).toBe('UNAUTHENTICATED');
  });

  it('rejects a token that claims a different algorithm (HS512 signed with our secret)', async () => {
    const token = await new SignJWT({ sid: claims.sessionId })
      .setProtectedHeader({ alg: 'HS512' })
      .setSubject(claims.userId)
      .setIssuer('souniqo-api')
      .setAudience('souniqo-web')
      .setExpirationTime(nowSeconds() + 600)
      .sign(keyOf(env.JWT_ACCESS_SECRET));
    expect((await failureOf(token)).code).toBe('UNAUTHENTICATED');
  });

  it.each(['', 'garbage', 'a.b.c', 'a.b', '....'])(
    'rejects the junk value %j',
    async (junk) => {
      expect((await failureOf(junk)).code).toBe('UNAUTHENTICATED');
    },
  );
});
