import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { map, type Observable } from 'rxjs';
import { skipEnvelopeKey } from './decorators.js';

/** Wraps successful responses as { data, meta: { requestId } }. Empty responses (204) stay empty. */
@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const skip = this.reflector.getAllAndOverride<boolean | undefined>(
      skipEnvelopeKey,
      [context.getHandler(), context.getClass()],
    );
    if (skip === true) {
      return next.handle();
    }
    const req = context.switchToHttp().getRequest<Request>();
    return next
      .handle()
      .pipe(
        map((data: unknown) =>
          data === undefined
            ? data
            : { data, meta: { requestId: req.requestId } },
        ),
      );
  }
}
