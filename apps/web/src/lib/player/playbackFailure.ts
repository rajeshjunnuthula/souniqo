import { ApiError, type ClientErrorCode } from '../api/apiError';
import { rateLimitedMessage, serviceMessages } from '../failureMessages';

/** What the player tells the listener, and whether it should move on to the next track by itself. */
export interface PlaybackFailure {
  message: string;
  /** The track itself is the problem (removed), so trying the next one makes sense. */
  skipTrack: boolean;
}

export const genericFailureMessage = "Couldn't play this track. Try again.";
const trackGone: PlaybackFailure = {
  message: "This track isn't available.",
  skipTrack: true,
};
const tryAgainLater = (message: string): PlaybackFailure => ({
  message,
  skipTrack: false,
});

/** Only the codes that need their own words; everything else gets the generic message. */
const byCode: Partial<Record<ClientErrorCode, PlaybackFailure>> = {
  TRACK_UNAVAILABLE: trackGone,
  NOT_FOUND: trackGone,
  ...Object.fromEntries(
    Object.entries(serviceMessages).map(([code, message]) => [
      code,
      tryAgainLater(message),
    ]),
  ),
};

/** Turns whatever went wrong while asking for a play link into words for the listener. */
export function describeFailure(error: unknown): PlaybackFailure {
  if (!(error instanceof ApiError)) {
    return tryAgainLater(genericFailureMessage);
  }
  if (error.code === 'RATE_LIMITED') {
    return tryAgainLater(rateLimitedMessage(error.retryAfterSeconds));
  }
  return byCode[error.code] ?? tryAgainLater(genericFailureMessage);
}
