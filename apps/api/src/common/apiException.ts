import { HttpException } from '@nestjs/common';
import type { ApiErrorCode, ApiErrorDetail } from '@souniqo/contracts';

/** An error the API deliberately reports to clients, with a stable machine-readable code. */
export class ApiException extends HttpException {
  constructor(
    status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly details?: ApiErrorDetail[],
  ) {
    super({ code, message }, status);
  }
}

/** The one wording for "no valid login", so every 401 reads the same. */
export const notLoggedInMessage = 'You are not logged in.';

export function notLoggedIn(): ApiException {
  return new ApiException(401, 'UNAUTHENTICATED', notLoggedInMessage);
}

/** Sent to the client unchanged. The health endpoints use this: they have their own contract. */
export class RawBodyException extends HttpException {}
