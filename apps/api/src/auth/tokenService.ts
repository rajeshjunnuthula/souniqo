import { Inject, Injectable } from '@nestjs/common';
import { errors, jwtVerify, SignJWT } from 'jose';
import { ApiException } from '../common/apiException.js';
import type { Env } from '../env.js';
import { envToken } from '../infra/tokens.js';

const issuer = 'souniqo-api';
const audience = 'souniqo-web';

export interface AccessClaims {
  userId: string;
  sessionId: string;
}

/** Short-lived signed access tokens (HS256). Refresh tokens are opaque and live in SessionService. */
@Injectable()
export class TokenService {
  private readonly key: Uint8Array;
  private readonly ttlSeconds: number;

  constructor(@Inject(envToken) env: Env) {
    this.key = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
    this.ttlSeconds = env.ACCESS_TOKEN_TTL_SECONDS;
  }

  signAccessToken(claims: AccessClaims): Promise<string> {
    const issuedAt = Math.floor(Date.now() / 1000);
    return new SignJWT({ sid: claims.sessionId })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(claims.userId)
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + this.ttlSeconds)
      .sign(this.key);
  }

  async verifyAccessToken(token: string): Promise<AccessClaims> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        // Pinning the algorithm is what rejects "alg: none" and algorithm-swap forgeries.
        algorithms: ['HS256'],
        issuer,
        audience,
        requiredClaims: ['sub', 'sid', 'exp'],
      });
      if (
        typeof payload.sub !== 'string' ||
        typeof payload['sid'] !== 'string'
      ) {
        throw new Error('malformed claims');
      }
      return { userId: payload.sub, sessionId: payload['sid'] };
    } catch (error) {
      if (error instanceof errors.JWTExpired) {
        throw new ApiException(
          401,
          'ACCESS_TOKEN_EXPIRED',
          'Your session needs to be refreshed.',
        );
      }
      throw new ApiException(401, 'UNAUTHENTICATED', 'You are not logged in.');
    }
  }
}
