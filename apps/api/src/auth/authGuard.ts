import {
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ApiException } from '../common/apiException.js';
import { isPublicKey } from '../common/decorators.js';
import type { Env } from '../env.js';
import { envToken } from '../infra/tokens.js';
import { cookieNames } from './authCookies.js';
import { SessionService } from './sessionService.js';
import { TokenService } from './tokenService.js';

/**
 * Default-deny: every route needs a valid session unless it is marked @Public().
 * The access token proves who you are; the session lookup makes logout take effect at once.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly sessions: SessionService,
    @Inject(envToken) private readonly env: Env,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(
      isPublicKey,
      [context.getHandler(), context.getClass()],
    );
    if (isPublic === true) {
      return true;
    }

    const req = context.switchToHttp().getRequest<Request>();
    const token: unknown = req.cookies?.[cookieNames(this.env).access];
    if (typeof token !== 'string' || token === '') {
      throw new ApiException(401, 'UNAUTHENTICATED', 'You are not logged in.');
    }
    const claims = await this.tokens.verifyAccessToken(token);
    const user = await this.sessions.findActiveUser(
      claims.sessionId,
      claims.userId,
    );
    if (!user) {
      throw new ApiException(401, 'UNAUTHENTICATED', 'You are not logged in.');
    }
    req.auth = { userId: claims.userId, sessionId: claims.sessionId, user };
    return true;
  }
}
