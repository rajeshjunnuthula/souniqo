import type { ApiErrorDetail } from '@souniqo/contracts';
import { ApiError, type ClientErrorCode } from '../api/apiError';

export type FieldName = 'displayName' | 'email' | 'password';
export type FieldErrors = Partial<Record<FieldName, string>>;

/** What a form shows after a failed submit: a banner message, messages next to fields, or both. */
export interface FormFailure {
  alert: string | undefined;
  fieldErrors: FieldErrors;
}

const fieldNames: readonly FieldName[] = ['displayName', 'email', 'password'];
const fallbackAlert = 'Something went wrong. Please try again.';

/** Banner wording per error code. Codes not listed fall back to a generic message. */
const alertByCode: Partial<Record<ClientErrorCode, string>> = {
  INVALID_CREDENTIALS: 'Email or password is incorrect.',
  ACCOUNT_DISABLED: 'This account is disabled.',
  NETWORK_ERROR:
    "Can't reach SOUNIQO right now. Check your connection and try again.",
  FORBIDDEN_ORIGIN:
    'This request was blocked for your safety. Reload the page and try again.',
  SERVICE_UNAVAILABLE:
    'SOUNIQO is temporarily unavailable. Try again in a moment.',
};

function isFieldName(value: string): value is FieldName {
  return fieldNames.some((name) => name === value);
}

function fieldErrorsFrom(details: readonly ApiErrorDetail[]): FieldErrors {
  return Object.fromEntries(
    details
      .filter((detail) => isFieldName(detail.field))
      .map((detail) => [detail.field, detail.message]),
  );
}

/** Turns whatever a submit threw into something a form can show. */
export function toFormFailure(error: unknown): FormFailure {
  if (!(error instanceof ApiError)) {
    return { alert: fallbackAlert, fieldErrors: {} };
  }
  if (error.code === 'EMAIL_TAKEN') {
    return { alert: undefined, fieldErrors: { email: error.message } };
  }
  if (error.code === 'VALIDATION_ERROR') {
    const fieldErrors = fieldErrorsFrom(error.details);
    const hasFieldErrors = Object.keys(fieldErrors).length > 0;
    return {
      alert: hasFieldErrors
        ? undefined
        : 'Check the details you entered and try again.',
      fieldErrors,
    };
  }
  if (error.code === 'RATE_LIMITED') {
    // The server's wording already says how long to wait.
    return { alert: error.message, fieldErrors: {} };
  }
  return { alert: alertByCode[error.code] ?? fallbackAlert, fieldErrors: {} };
}
