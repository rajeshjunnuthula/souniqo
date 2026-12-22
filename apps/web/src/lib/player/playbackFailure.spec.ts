import { describe, expect, it } from 'vitest';
import { ApiError, type ClientErrorCode } from '../api/apiError';
import { describeFailure, genericFailureMessage } from './playbackFailure';

const failure = (
  code: ClientErrorCode,
  retryAfterSeconds?: number,
): ReturnType<typeof describeFailure> =>
  describeFailure(
    new ApiError({ status: 0, code, message: 'raw', retryAfterSeconds }),
  );

describe('describeFailure', () => {
  it.each(['TRACK_UNAVAILABLE', 'NOT_FOUND'] as const)(
    'skips ahead when the track itself is gone (%s)',
    (code) => {
      expect(failure(code)).toEqual({
        message: "This track isn't available.",
        skipTrack: true,
      });
    },
  );

  it.each([
    ['UPSTREAM_UNAVAILABLE', /music service isn't responding/],
    ['SERVICE_UNAVAILABLE', /temporarily unavailable/],
    ['NETWORK_ERROR', /Can't reach SOUNIQO/],
    ['UNAUTHENTICATED', /Log in again/],
    ['SESSION_REVOKED', /Log in again/],
  ] as const)('explains %s and does not skip', (code, words) => {
    const result = failure(code);
    expect(result.message).toMatch(words);
    expect(result.skipTrack).toBe(false);
  });

  it('says how long to wait when rate limited', () => {
    expect(failure('RATE_LIMITED', 42).message).toBe(
      'Too many requests. Try again in 42 seconds.',
    );
    expect(failure('RATE_LIMITED', 1).message).toBe(
      'Too many requests. Try again in 1 second.',
    );
    expect(failure('RATE_LIMITED').message).toBe(
      'Too many requests. Try again in a moment.',
    );
    expect(failure('RATE_LIMITED', 5).skipTrack).toBe(false);
  });

  it.each(['INTERNAL_ERROR', 'INVALID_RESPONSE', 'VALIDATION_ERROR'] as const)(
    'uses the generic message for %s, without skipping',
    (code) => {
      expect(failure(code)).toEqual({
        message: genericFailureMessage,
        skipTrack: false,
      });
    },
  );

  it('uses the generic message for anything that is not an API error', () => {
    expect(describeFailure(new Error('boom'))).toEqual({
      message: genericFailureMessage,
      skipTrack: false,
    });
    expect(describeFailure('text')).toEqual({
      message: genericFailureMessage,
      skipTrack: false,
    });
  });

  it('never repeats the raw server message to the listener', () => {
    expect(failure('INTERNAL_ERROR').message).not.toContain('raw');
  });
});
