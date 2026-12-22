import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthContext } from './authTypes.js';

/** The logged-in user of a protected route (set by AuthGuard). */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthContext => {
    const req = context.switchToHttp().getRequest<Request>();
    if (!req.auth) {
      // Cannot happen on a protected route; fail loudly if a route forgets the guard.
      throw new Error(
        'CurrentUser used on a route without an authenticated user',
      );
    }
    return req.auth;
  },
);
