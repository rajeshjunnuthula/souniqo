import { describe, expect, it } from 'vitest';
import { ApiError, type ClientErrorCode } from '../api/apiError';
import { describeChangeFailure, genericChangeMessage } from './changeFailure';

const fail = (
  code: ClientErrorCode,
  message = 'raw server words',
  retryAfterSeconds?: number,
) =>
  describeChangeFailure(
    new ApiError({ status: 0, code, message, retryAfterSeconds }),
  );

describe('describeChangeFailure', () => {
  it.each(['LIMIT_REACHED', 'NOT_FOUND'] as const)(
    'shows the server’s own words for %s',
    (code) => {
      expect(fail(code, 'You can have up to 100 playlists.')).toBe(
        'You can have up to 100 playlists.',
      );
    },
  );

  it('says how long to wait when rate limited', () => {
    expect(fail('RATE_LIMITED', 'x', 9)).toBe(
      'Too many requests. Try again in 9 seconds.',
    );
  });

  it.each([
    ['UPSTREAM_UNAVAILABLE', /music service/],
    ['SERVICE_UNAVAILABLE', /temporarily unavailable/],
    ['NETWORK_ERROR', /Can't reach SOUNIQO/],
    ['UNAUTHENTICATED', /Log in again/],
  ] as const)('explains %s', (code, words) => {
    expect(fail(code)).toMatch(words);
  });

  it.each([
    'INTERNAL_ERROR',
    'INVALID_RESPONSE',
    'VALIDATION_ERROR',
    'FORBIDDEN_ORIGIN',
  ] as const)('never repeats the raw server text for %s', (code) => {
    expect(fail(code)).toBe(genericChangeMessage);
  });

  it('uses the generic words for anything that is not an API error', () => {
    expect(describeChangeFailure(new Error('boom'))).toBe(genericChangeMessage);
    expect(describeChangeFailure('text')).toBe(genericChangeMessage);
  });
});
