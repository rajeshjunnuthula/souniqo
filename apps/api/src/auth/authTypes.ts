import type { PublicUser } from '@souniqo/contracts';

/** Who is making the request, set by AuthGuard on every protected route. */
export interface AuthContext {
  userId: string;
  sessionId: string;
  user: PublicUser;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface AuthResult extends AuthTokens {
  user: PublicUser;
}

export interface RequestContext {
  userAgent?: string | undefined;
}
