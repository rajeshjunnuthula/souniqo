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

/** Sent to the client unchanged. The health endpoints use this: they have their own contract. */
export class RawBodyException extends HttpException {}
