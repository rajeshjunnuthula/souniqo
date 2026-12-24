import { describe, expect, it } from 'vitest';
import { ApiError, type ClientErrorCode } from '../api/apiError';
import {
  describeLoadFailure,
  genericLoadMessage,
  notFoundLoadMessage,
} from './loadFailure';

const message = (code: ClientErrorCode, retryAfterSeconds?: number): string =>
  describeLoadFailure(
    new ApiError({ status: 0, code, message: 'raw', retryAfterSeconds }),
  );

describe('describeLoadFailure', () => {
  it.each([
    ['UPSTREAM_UNAVAILABLE', /music service isn't responding/],
    ['SERVICE_UNAVAILABLE', /temporarily unavailable/],
    ['NETWORK_ERROR', /Can't reach SOUNIQO/],
    ['UNAUTHENTICATED', /Log in again/],
  ] as const)('explains %s', (code, words) => {
    expect(message(code)).toMatch(words);
  });

  it('says it could not find something that is gone, or is not the listener’s', () => {
    expect(message('NOT_FOUND')).toBe(notFoundLoadMessage);
  });

  it('says how long to wait when rate limited', () => {
    expect(message('RATE_LIMITED', 12)).toBe(
      'Too many requests. Try again in 12 seconds.',
    );
  });

  it.each(['INTERNAL_ERROR', 'INVALID_RESPONSE', 'VALIDATION_ERROR'] as const)(
    'uses the generic message for %s',
    (code) => {
      expect(message(code)).toBe(genericLoadMessage);
    },
  );

  it('uses the generic message for anything that is not an API error, and never the raw text', () => {
    expect(describeLoadFailure(new Error('boom'))).toBe(genericLoadMessage);
    expect(message('INTERNAL_ERROR')).not.toContain('raw');
  });
});
