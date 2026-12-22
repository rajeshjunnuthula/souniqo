import {
  HttpException,
  Logger,
  NotFoundException,
  type ArgumentsHost,
} from '@nestjs/common';
import type { ApiErrorResponse } from '@souniqo/contracts';
import { describe, expect, it, vi } from 'vitest';
import { ApiException, RawBodyException } from './apiException.js';
import { ApiExceptionFilter, toApiError } from './apiExceptionFilter.js';

function handle(exception: unknown, requestId: string | null = 'req_test0001') {
  let status = 0;
  let body: unknown;
  const res = {
    status(code: number) {
      status = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
    },
  };
  const req = {
    method: 'GET',
    originalUrl: '/x',
    requestId: requestId ?? undefined,
  };
  const host = {
    switchToHttp: () => ({ getResponse: () => res, getRequest: () => req }),
  } as unknown as ArgumentsHost;
  new ApiExceptionFilter().catch(exception, host);
  return { status, body: body as ApiErrorResponse };
}

describe('ApiExceptionFilter', () => {
  it('reports an ApiException with its own code, message and details', () => {
    const { status, body } = handle(
      new ApiException(400, 'VALIDATION_ERROR', 'Bad.', [
        { field: 'email', message: 'Nope.' },
      ]),
    );
    expect(status).toBe(400);
    expect(body).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Bad.',
        requestId: 'req_test0001',
        details: [{ field: 'email', message: 'Nope.' }],
      },
    });
  });

  it('maps framework errors to generic bodies', () => {
    const { status, body } = handle(
      new NotFoundException('Cannot GET /secret/internal/path'),
    );
    expect(status).toBe(404);
    expect(body.error).toMatchObject({
      code: 'NOT_FOUND',
      message: 'Not found.',
    });
  });

  it('hides the details of unexpected errors and answers 500', () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { status, body } = handle(
      new Error('password for db user souniqo is hunter2'),
    );
    expect(status).toBe(500);
    expect(body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(body)).not.toContain('hunter2');
    expect(JSON.stringify(body)).not.toMatch(/\bat \w+/); // no stack trace
  });

  it('handles non-Error throws', () => {
    expect(handle('just a string').status).toBe(500);
    expect(handle(undefined).status).toBe(500);
  });

  it('passes a RawBodyException body through unchanged (health checks)', () => {
    const payload = {
      status: 'unavailable',
      checks: { postgres: 'up', redis: 'down' },
    };
    const result = handle(new RawBodyException(payload, 503));
    expect(result.status).toBe(503);
    expect(result.body).toEqual(payload);
  });

  it('turns malformed-JSON errors from the body parser into a 400', () => {
    const parserError = Object.assign(new SyntaxError('Unexpected token'), {
      status: 400,
      expose: true,
      type: 'entity.parse.failed',
    });
    const { status, body } = handle(parserError);
    expect(status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });

  it('turns an oversized body into 413 PAYLOAD_TOO_LARGE', () => {
    const tooLarge = Object.assign(new Error('request entity too large'), {
      statusCode: 413,
      expose: true,
    });
    expect(handle(tooLarge).body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('does not trust a status on an error that is not marked safe to expose', () => {
    expect(
      toApiError(Object.assign(new Error('x'), { status: 418 })).status,
    ).toBe(500);
  });

  it('falls back to a placeholder when the request id is missing', () => {
    expect(
      handle(new ApiException(401, 'UNAUTHENTICATED', 'x'), null).body.error
        .requestId,
    ).toBe('unknown');
  });

  it.each([
    [502, 'UPSTREAM_UNAVAILABLE'],
    [410, 'TRACK_UNAVAILABLE'],
  ] as const)('maps a bare %i to the %s code', (status, code) => {
    expect(
      toApiError(new HttpException('internal detail', status)),
    ).toMatchObject({
      status,
      code,
    });
  });

  it('keeps 5xx statuses of framework errors', () => {
    expect(toApiError(new HttpException('x', 503))).toMatchObject({
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
    });
  });
});
