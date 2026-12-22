import { describe, expect, it } from 'vitest';
import { ApiError, type ClientErrorCode } from '../api/apiError';
import { toFormFailure } from './authErrors';

const failure = (
  code: ClientErrorCode,
  message = 'Server words.',
  details?: { field: string; message: string }[],
) => new ApiError({ status: 400, code, message, details });

describe('toFormFailure', () => {
  it.each([
    ['INVALID_CREDENTIALS', 'Email or password is incorrect.'],
    ['ACCOUNT_DISABLED', 'This account is disabled.'],
    [
      'SERVICE_UNAVAILABLE',
      'SOUNIQO is temporarily unavailable. Try again in a moment.',
    ],
  ] as const)('shows fixed wording for %s', (code, expected) => {
    expect(toFormFailure(failure(code))).toEqual({
      alert: expected,
      fieldErrors: {},
    });
  });

  it('explains a network problem in plain words', () => {
    expect(toFormFailure(failure('NETWORK_ERROR')).alert).toMatch(
      /Can't reach SOUNIQO/,
    );
  });

  it('puts "email already taken" next to the email field, with no banner', () => {
    expect(
      toFormFailure(
        failure('EMAIL_TAKEN', 'An account with this email already exists.'),
      ),
    ).toEqual({
      alert: undefined,
      fieldErrors: { email: 'An account with this email already exists.' },
    });
  });

  it('maps validation details onto the matching fields and ignores unknown ones', () => {
    const result = toFormFailure(
      failure('VALIDATION_ERROR', 'Invalid.', [
        { field: 'email', message: 'Enter a valid email address.' },
        { field: 'password', message: 'Use at least 10 characters.' },
        { field: 'somethingElse', message: 'Not ours.' },
      ]),
    );
    expect(result).toEqual({
      alert: undefined,
      fieldErrors: {
        email: 'Enter a valid email address.',
        password: 'Use at least 10 characters.',
      },
    });
  });

  it('falls back to a banner when validation names no field we know', () => {
    const result = toFormFailure(
      failure('VALIDATION_ERROR', 'Invalid.', [
        { field: 'body', message: 'Required.' },
      ]),
    );
    expect(result.alert).toBe('Check the details you entered and try again.');
    expect(result.fieldErrors).toEqual({});
  });

  it('passes the server wording of a rate limit through (it says how long to wait)', () => {
    const message = 'Too many attempts. Try again in 45 seconds.';
    expect(toFormFailure(failure('RATE_LIMITED', message))).toEqual({
      alert: message,
      fieldErrors: {},
    });
  });

  it('never shows internal wording for codes it has no copy for', () => {
    const result = toFormFailure(
      failure('INTERNAL_ERROR', 'stack: boom at db.ts:12'),
    );
    expect(result.alert).toBe('Something went wrong. Please try again.');
  });

  it('copes with errors that are not ApiErrors', () => {
    expect(toFormFailure(new TypeError('x')).alert).toBe(
      'Something went wrong. Please try again.',
    );
    expect(toFormFailure('a string').alert).toBe(
      'Something went wrong. Please try again.',
    );
    expect(toFormFailure(undefined).alert).toBe(
      'Something went wrong. Please try again.',
    );
  });
});
