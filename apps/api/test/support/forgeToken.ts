import { SignJWT } from 'jose';

/** Builds an access token by hand, so a test can break exactly one thing about it. */
export function forgeAccessToken(options: {
  secret: string;
  userId: string;
  sessionId: string;
  expiresInSeconds?: number;
}): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ sid: options.sessionId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(options.userId)
    .setIssuer('souniqo-api')
    .setAudience('souniqo-web')
    .setIssuedAt(now - 10)
    .setExpirationTime(now + (options.expiresInSeconds ?? 600))
    .sign(new TextEncoder().encode(options.secret));
}
