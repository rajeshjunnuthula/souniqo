import { z } from 'zod';
import { metaSchema } from './envelope.js';

export const passwordMinLength = 10;
export const passwordMaxLength = 128;
export const displayNameMaxLength = 60;

/** Emails are trimmed and lowercased here, matching the database CHECK on users.emailNormalized. */
export const normalizedEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'Email is too long.')
  .pipe(z.email('Enter a valid email address.'));

/** No composition rules (they do not help); a length cap stops huge inputs being hashed. */
export const passwordSchema = z
  .string()
  .min(passwordMinLength, `Use at least ${passwordMinLength} characters.`)
  .max(passwordMaxLength, `Use at most ${passwordMaxLength} characters.`);

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter your name.')
  .max(displayNameMaxLength, `Use at most ${displayNameMaxLength} characters.`);

export const registerRequestSchema = z.object({
  displayName: displayNameSchema,
  email: normalizedEmailSchema,
  password: passwordSchema,
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const loginRequestSchema = z.object({
  email: normalizedEmailSchema,
  // No minimum here: the rules for new passwords must not lock out older accounts.
  password: z.string().min(1, 'Enter your password.').max(passwordMaxLength),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const publicUserSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  displayName: z.string(),
});
export type PublicUser = z.infer<typeof publicUserSchema>;

/** Body of register, login, refresh and GET /v1/me. */
export const userResponseSchema = z.object({
  data: z.object({ user: publicUserSchema }),
  meta: metaSchema,
});
export type UserResponse = z.infer<typeof userResponseSchema>;

export const apiErrorCodeSchema = z.enum([
  'VALIDATION_ERROR',
  'INVALID_CREDENTIALS',
  'EMAIL_TAKEN',
  'UNAUTHENTICATED',
  'ACCESS_TOKEN_EXPIRED',
  'REFRESH_RETRY',
  'SESSION_REVOKED',
  'ACCOUNT_DISABLED',
  'FORBIDDEN_ORIGIN',
  'FORBIDDEN',
  'NOT_FOUND',
  'RATE_LIMITED',
  'PAYLOAD_TOO_LARGE',
  'SERVICE_UNAVAILABLE',
  'UPSTREAM_UNAVAILABLE',
  'TRACK_UNAVAILABLE',
  'LIMIT_REACHED',
  'INTERNAL_ERROR',
]);
export type ApiErrorCode = z.infer<typeof apiErrorCodeSchema>;

export const apiErrorDetailSchema = z.object({
  field: z.string(),
  message: z.string(),
});
export type ApiErrorDetail = z.infer<typeof apiErrorDetailSchema>;

export const apiErrorResponseSchema = z.object({
  error: z.object({
    code: apiErrorCodeSchema,
    message: z.string(),
    requestId: z.string(),
    details: z.array(apiErrorDetailSchema).optional(),
  }),
});
export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;
