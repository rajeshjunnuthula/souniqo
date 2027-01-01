import { ApiError } from '../api/apiError';

/** What to do with an event the server did not take. */
export type FailureHandling =
  /** It can never work (the server says it is wrong or the song is gone): forget it. */
  | 'drop'
  /** The person is not logged in (or not allowed): keep it and wait for a login, do not keep asking. */
  | 'hold'
  /** It may well work later (offline, server busy or down, rate limit): keep it and try again. */
  | 'retry';

export function handlingOf(error: unknown): FailureHandling {
  if (error instanceof ApiError) {
    if (error.status === 400 || error.status === 404) {
      return 'drop';
    }
    if (error.status === 401 || error.status === 403) {
      return 'hold';
    }
  }
  return 'retry';
}

/** A "500" is the server choking on this very event, which will not get better; other failures will. */
export function isServerChoke(error: unknown): boolean {
  return error instanceof ApiError && error.status === 500;
}

export interface RetrySettings {
  baseDelayMs: number;
  maxDelayMs: number;
  /** After this many "500" answers to one event, it is let go so it cannot block the ones behind it. */
  maxServerChokes: number;
}

export const defaultRetrySettings: RetrySettings = {
  baseDelayMs: 1_000,
  maxDelayMs: 60_000,
  maxServerChokes: 5,
};

/**
 * How long to wait before the next try after `failures` failures in a row: 1 s, 2 s, 4 s, and so on
 * up to a minute. A "too many requests" answer that says how long to wait is believed (also up to a
 * minute), but never shortened below the usual wait.
 */
export function retryDelayMs(
  failures: number,
  error: unknown,
  settings: RetrySettings = defaultRetrySettings,
): number {
  const usual = Math.min(
    settings.maxDelayMs,
    settings.baseDelayMs * 2 ** Math.max(0, failures - 1),
  );
  if (error instanceof ApiError && error.retryAfterSeconds !== undefined) {
    return Math.min(
      settings.maxDelayMs,
      Math.max(usual, error.retryAfterSeconds * 1000),
    );
  }
  return usual;
}
