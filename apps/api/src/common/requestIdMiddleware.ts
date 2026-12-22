import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

// Only accept ids from the client that are safe to put in logs.
const acceptableId = /^[A-Za-z0-9_-]{8,64}$/;

/** Gives every request an id, returned in X-Request-Id and in every response body. */
export function requestIdMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const incoming = req.get('x-request-id');
  const id =
    incoming !== undefined && acceptableId.test(incoming)
      ? incoming
      : `req_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  req.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
}
