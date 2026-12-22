import { ApiError } from '../api/apiError';
import { rateLimitedMessage, serviceMessages } from '../failureMessages';

export const genericLoadMessage = "Couldn't load music. Try again.";

/** Turns whatever went wrong while loading a list of tracks into words for the listener. */
export function describeLoadFailure(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return genericLoadMessage;
  }
  if (error.code === 'RATE_LIMITED') {
    return rateLimitedMessage(error.retryAfterSeconds);
  }
  return serviceMessages[error.code] ?? genericLoadMessage;
}
