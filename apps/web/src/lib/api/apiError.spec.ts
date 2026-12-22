import { describe, expect, it } from 'vitest';
import { ApiError, isAbortError } from './apiError';

describe('isAbortError', () => {
  it('is true for a request that was cancelled on purpose', () => {
    expect(isAbortError(new DOMException('Aborted', 'AbortError'))).toBe(true);
  });

  it.each([
    ['a timeout', new DOMException('Timed out', 'TimeoutError')],
    ['another browser error', new DOMException('No', 'NotAllowedError')],
    ['an ordinary error', new Error('AbortError')],
    [
      'an error from the API',
      new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'x' }),
    ],
    ['text', 'AbortError'],
    ['nothing', undefined],
  ])('is false for %s', (_name, error) => {
    expect(isAbortError(error)).toBe(false);
  });
});
