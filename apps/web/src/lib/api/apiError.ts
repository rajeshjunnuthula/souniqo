import type { ApiErrorCode, ApiErrorDetail } from '@souniqo/contracts';

/** Everything the API can say, plus the two failures that happen before it answers properly. */
export type ClientErrorCode =
  ApiErrorCode | 'NETWORK_ERROR' | 'INVALID_RESPONSE';

export interface ApiErrorInit {
  /** HTTP status, or 0 when the request never got an answer. */
  status: number;
  code: ClientErrorCode;
  message: string;
  details?: ApiErrorDetail[] | undefined;
  /** From the Retry-After header of a 429. */
  retryAfterSeconds?: number | undefined;
}

/** A failed API call, in one shape no matter how it failed. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ClientErrorCode;
  readonly details: ApiErrorDetail[];
  readonly retryAfterSeconds: number | undefined;

  constructor(init: ApiErrorInit) {
    super(init.message);
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
    this.details = init.details ?? [];
    this.retryAfterSeconds = init.retryAfterSeconds;
  }
}

/** True when a request was cancelled on purpose (for example a newer search replaced it). Not a failure. */
export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}
