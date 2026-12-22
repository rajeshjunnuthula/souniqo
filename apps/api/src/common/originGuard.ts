import {
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Env } from '../env.js';
import { envToken } from '../infra/tokens.js';
import { ApiException } from './apiException.js';

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence, on top of SameSite cookies: any request that changes state must come
 * from the SOUNIQO website. Browsers always send Origin on such requests; a missing or
 * different Origin is refused.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  private readonly allowedOrigin: string;

  constructor(@Inject(envToken) env: Env) {
    this.allowedOrigin = new URL(env.WEB_ORIGIN).origin;
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (safeMethods.has(req.method)) {
      return true;
    }
    if (req.get('origin') === this.allowedOrigin) {
      return true;
    }
    throw new ApiException(
      403,
      'FORBIDDEN_ORIGIN',
      'This request did not come from the SOUNIQO website.',
    );
  }
}
