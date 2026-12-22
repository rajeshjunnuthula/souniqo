import { registerRequestSchema } from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import { ApiException } from './apiException.js';
import { ZodValidationPipe } from './zodValidationPipe.js';

const pipe = new ZodValidationPipe(registerRequestSchema);
const valid = {
  displayName: 'Rajesh',
  email: 'RAJESH@example.com',
  password: 'a-long-enough-password',
};

function failureOf(value: unknown): ApiException {
  try {
    pipe.transform(value);
  } catch (error) {
    if (error instanceof ApiException) {
      return error;
    }
    throw error;
  }
  throw new Error('expected the pipe to reject the value');
}

describe('ZodValidationPipe', () => {
  it('returns the parsed, normalized value', () => {
    expect(pipe.transform(valid)).toEqual({
      ...valid,
      email: 'rajesh@example.com',
    });
  });

  it('rejects with a 400 VALIDATION_ERROR naming the fields', () => {
    const error = failureOf({ ...valid, email: 'nope', password: 'short' });
    expect(error.getStatus()).toBe(400);
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.details?.map((detail) => detail.field).sort()).toEqual([
      'email',
      'password',
    ]);
  });

  it('never echoes a submitted password back', () => {
    const secret = 'my-super-secret-pw';
    const error = failureOf({
      ...valid,
      email: 'nope',
      password: secret + 'x'.repeat(130),
    });
    expect(JSON.stringify([error.message, error.details])).not.toContain(
      secret,
    );
  });

  it.each([undefined, null, 'a string', 42, []])(
    'rejects a body of %j',
    (body) => {
      expect(failureOf(body).details?.[0]?.field).toBeTruthy();
    },
  );
});
