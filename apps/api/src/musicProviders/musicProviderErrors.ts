/** The provider failed, timed out, or answered with something we cannot use. */
export class ProviderUnavailableError extends Error {
  override readonly name = 'ProviderUnavailableError';
}

/** The track exists but cannot be played now (removed, hidden or locked). */
export class TrackUnavailableError extends Error {
  override readonly name = 'TrackUnavailableError';
}
