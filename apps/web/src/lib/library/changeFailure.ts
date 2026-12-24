import { ApiError } from '../api/apiError';
import { rateLimitedMessage, serviceMessages } from '../failureMessages';

export const genericChangeMessage = "Couldn't save that change. Try again.";

/** Where the server's own wording is clear and safe to show as it is (a full playlist, a song or playlist that is gone). */
const serverWordsFor: readonly string[] = ['LIMIT_REACHED', 'NOT_FOUND'];

/** Turns whatever went wrong while changing something in the library into words for the listener. */
export function describeChangeFailure(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return genericChangeMessage;
  }
  if (error.code === 'RATE_LIMITED') {
    return rateLimitedMessage(error.retryAfterSeconds);
  }
  if (serverWordsFor.includes(error.code)) {
    return error.message;
  }
  return serviceMessages[error.code] ?? genericChangeMessage;
}
