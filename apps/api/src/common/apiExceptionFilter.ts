import {
  Catch,
  HttpException,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type {
  ApiErrorCode,
  ApiErrorDetail,
  ApiErrorResponse,
} from '@souniqo/contracts';
import type { Request, Response } from 'express';
import {
  ApiException,
  notLoggedInMessage,
  RawBodyException,
} from './apiException.js';

interface ErrorShape {
  status: number;
  code: ApiErrorCode;
  message: string;
  details?: ApiErrorDetail[];
}

// Generic wording on purpose: never echo internal exception messages to clients.
const byStatus: Record<number, { code: ApiErrorCode; message: string }> = {
  400: { code: 'VALIDATION_ERROR', message: 'The request is invalid.' },
  401: { code: 'UNAUTHENTICATED', message: notLoggedInMessage },
  403: { code: 'FORBIDDEN', message: 'You are not allowed to do that.' },
  404: { code: 'NOT_FOUND', message: 'Not found.' },
  410: {
    code: 'TRACK_UNAVAILABLE',
    message: 'This track is not available.',
  },
  413: { code: 'PAYLOAD_TOO_LARGE', message: 'The request is too large.' },
  429: { code: 'RATE_LIMITED', message: 'Too many requests. Try again later.' },
  502: {
    code: 'UPSTREAM_UNAVAILABLE',
    message: 'The music service is not responding. Try again soon.',
  },
  503: {
    code: 'SERVICE_UNAVAILABLE',
    message: 'The service is temporarily unavailable.',
  },
};

const internalError: ErrorShape = {
  status: 500,
  code: 'INTERNAL_ERROR',
  message: 'Something went wrong.',
};

function shapeFor(status: number): ErrorShape {
  const known = byStatus[status];
  return known
    ? { status, ...known }
    : { ...internalError, status: status >= 500 ? status : 500 };
}

/** Errors thrown by Express middleware (for example malformed JSON) carry a 4xx status. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function clientErrorStatus(exception: unknown): number | undefined {
  if (!isRecord(exception)) {
    return undefined;
  }
  const { status, statusCode, expose } = exception;
  const code = typeof status === 'number' ? status : statusCode;
  return expose === true &&
    typeof code === 'number' &&
    code >= 400 &&
    code < 500
    ? code
    : undefined;
}

export function toApiError(exception: unknown): ErrorShape {
  if (exception instanceof ApiException) {
    return {
      status: exception.getStatus(),
      code: exception.code,
      message: exception.message,
      ...(exception.details ? { details: exception.details } : {}),
    };
  }
  if (exception instanceof HttpException) {
    return shapeFor(exception.getStatus());
  }
  const clientStatus = clientErrorStatus(exception);
  return clientStatus === undefined ? internalError : shapeFor(clientStatus);
}

/** Turns every failure into the documented { error: { code, message, requestId } } body. */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('Http');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request>();

    if (exception instanceof RawBodyException) {
      res.status(exception.getStatus()).json(exception.getResponse());
      return;
    }

    const error = toApiError(exception);
    const requestId = req.requestId ?? 'unknown';
    if (error.status >= 500) {
      this.logger.error(
        `${req.method} ${req.originalUrl} ${requestId}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
    const body: ApiErrorResponse = {
      error: {
        code: error.code,
        message: error.message,
        requestId,
        ...(error.details ? { details: error.details } : {}),
      },
    };
    res.status(error.status).json(body);
  }
}
