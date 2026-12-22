import type { FieldErrors, FormFailure } from '@/lib/auth/authErrors';

/** One value for "where is this form in its submit": never two flags that could disagree. */
export type SubmitState =
  | { status: 'idle' }
  | { status: 'pending' }
  | { status: 'failed'; failure: FormFailure };

export const idleState: SubmitState = { status: 'idle' };
export const pendingState: SubmitState = { status: 'pending' };

export function alertOf(state: SubmitState): string | undefined {
  return state.status === 'failed' ? state.failure.alert : undefined;
}

export function fieldErrorsOf(state: SubmitState): FieldErrors {
  return state.status === 'failed' ? state.failure.fieldErrors : {};
}
