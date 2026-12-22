import { describe, expect, it } from 'vitest';
import {
  apiErrorResponseSchema,
  loginRequestSchema,
  registerRequestSchema,
} from './auth.js';

const validRegister = {
  displayName: 'Rajesh',
  email: 'rajesh@example.com',
  password: 'a-long-enough-password',
};

describe('registerRequestSchema', () => {
  it('normalizes the email (trim + lowercase) and trims the name', () => {
    const parsed = registerRequestSchema.parse({
      ...validRegister,
      displayName: '  Rajesh  ',
      email: '  Rajesh@Example.COM ',
    });
    expect(parsed.email).toBe('rajesh@example.com');
    expect(parsed.displayName).toBe('Rajesh');
  });

  it('never trims or changes the password', () => {
    const password = '  spaces are part of it  ';
    expect(
      registerRequestSchema.parse({ ...validRegister, password }).password,
    ).toBe(password);
  });

  it.each([
    ['too short', 'short'],
    ['too long', 'x'.repeat(129)],
  ])('rejects a password that is %s', (_label, password) => {
    expect(
      registerRequestSchema.safeParse({ ...validRegister, password }).success,
    ).toBe(false);
  });

  it('accepts the length limits exactly', () => {
    expect(
      registerRequestSchema.safeParse({
        ...validRegister,
        password: 'x'.repeat(10),
      }).success,
    ).toBe(true);
    expect(
      registerRequestSchema.safeParse({
        ...validRegister,
        password: 'x'.repeat(128),
      }).success,
    ).toBe(true);
  });

  it.each(['', 'not-an-email', 'a@', '@b.co', 'a b@c.co'])(
    'rejects the email %j',
    (email) => {
      expect(
        registerRequestSchema.safeParse({ ...validRegister, email }).success,
      ).toBe(false);
    },
  );

  it('rejects an empty or overlong name', () => {
    expect(
      registerRequestSchema.safeParse({ ...validRegister, displayName: '   ' })
        .success,
    ).toBe(false);
    expect(
      registerRequestSchema.safeParse({
        ...validRegister,
        displayName: 'n'.repeat(61),
      }).success,
    ).toBe(false);
  });

  it('ignores fields it does not know (no mass assignment)', () => {
    const parsed = registerRequestSchema.parse({
      ...validRegister,
      status: 'disabled',
      id: 'x',
    });
    expect(Object.keys(parsed).sort()).toEqual([
      'displayName',
      'email',
      'password',
    ]);
  });
});

describe('loginRequestSchema', () => {
  it('does not enforce the new-password minimum on login', () => {
    expect(
      loginRequestSchema.safeParse({ email: 'a@b.co', password: 'old' })
        .success,
    ).toBe(true);
  });

  it('still caps the length so huge inputs are never hashed', () => {
    expect(
      loginRequestSchema.safeParse({
        email: 'a@b.co',
        password: 'x'.repeat(129),
      }).success,
    ).toBe(false);
  });
});

describe('apiErrorResponseSchema', () => {
  it('accepts the documented error envelope', () => {
    const body = {
      error: {
        code: 'INVALID_CREDENTIALS',
        message: 'Nope.',
        requestId: 'req_1',
      },
    };
    expect(apiErrorResponseSchema.parse(body)).toEqual(body);
  });

  it('rejects an unknown error code', () => {
    expect(
      apiErrorResponseSchema.safeParse({
        error: { code: 'WHATEVER', message: 'x', requestId: 'r' },
      }).success,
    ).toBe(false);
  });
});
