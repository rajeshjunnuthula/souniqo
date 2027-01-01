import { describe, expect, it } from 'vitest';
import { ApiError, type ClientErrorCode } from '../api/apiError';
import {
  defaultRetrySettings,
  handlingOf,
  isServerChoke,
  retryDelayMs,
} from './failureHandling';

const failure = (
  status: number,
  code: ClientErrorCode = 'INTERNAL_ERROR',
  retryAfterSeconds?: number,
) => new ApiError({ status, code, message: 'raw', retryAfterSeconds });

describe('handlingOf', () => {
  it.each([
    ['an invalid event (400)', failure(400, 'VALIDATION_ERROR'), 'drop'],
    ['a song that is gone (404)', failure(404, 'NOT_FOUND'), 'drop'],
    ['not logged in (401)', failure(401, 'UNAUTHENTICATED'), 'hold'],
    ['not allowed (403)', failure(403, 'FORBIDDEN_ORIGIN'), 'hold'],
    ['too many requests (429)', failure(429, 'RATE_LIMITED', 5), 'retry'],
    ['the server choking (500)', failure(500), 'retry'],
    ['the database down (503)', failure(503, 'SERVICE_UNAVAILABLE'), 'retry'],
    ['a bad gateway (502)', failure(502, 'UPSTREAM_UNAVAILABLE'), 'retry'],
    ['no network', failure(0, 'NETWORK_ERROR'), 'retry'],
    ['an answer we could not read', failure(201, 'INVALID_RESPONSE'), 'retry'],
    ['something that is not an API error', new Error('boom'), 'retry'],
    ['a plain string', 'oops', 'retry'],
  ] as const)('%s is %s', (_label, error, expected) => {
    expect(handlingOf(error)).toBe(expected);
  });
});

describe('isServerChoke', () => {
  it('is true only for a 500 from the API', () => {
    expect(isServerChoke(failure(500))).toBe(true);
    expect(isServerChoke(failure(503, 'SERVICE_UNAVAILABLE'))).toBe(false);
    expect(isServerChoke(failure(0, 'NETWORK_ERROR'))).toBe(false);
    expect(isServerChoke(new Error('500'))).toBe(false);
  });
});

describe('retryDelayMs', () => {
  const { baseDelayMs, maxDelayMs } = defaultRetrySettings;

  it('doubles from the base each failure in a row', () => {
    const delays = [1, 2, 3, 4, 5].map((n) =>
      retryDelayMs(n, failure(0, 'NETWORK_ERROR')),
    );
    expect(delays).toEqual([
      baseDelayMs,
      baseDelayMs * 2,
      baseDelayMs * 4,
      baseDelayMs * 8,
      baseDelayMs * 16,
    ]);
  });

  it('never waits more than the longest delay, however many failures', () => {
    expect(retryDelayMs(7, failure(0, 'NETWORK_ERROR'))).toBe(maxDelayMs);
    expect(retryDelayMs(500, failure(0, 'NETWORK_ERROR'))).toBe(maxDelayMs);
  });

  it('treats zero failures like the first', () => {
    expect(retryDelayMs(0, failure(0, 'NETWORK_ERROR'))).toBe(baseDelayMs);
  });

  it('believes a "try again in N seconds" answer when it asks for longer than usual', () => {
    expect(retryDelayMs(1, failure(429, 'RATE_LIMITED', 20))).toBe(20_000);
  });

  it('never shortens the usual wait because of a short "try again" answer', () => {
    expect(retryDelayMs(4, failure(429, 'RATE_LIMITED', 1))).toBe(
      baseDelayMs * 8,
    );
  });

  it('caps a very long "try again" answer at the longest delay', () => {
    expect(retryDelayMs(1, failure(429, 'RATE_LIMITED', 3_600))).toBe(
      maxDelayMs,
    );
  });
});
