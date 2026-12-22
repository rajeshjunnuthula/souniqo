import type { ClientErrorCode } from './api/apiError';

/** Words for the failures that mean the same thing wherever they happen (playing, searching, browsing). */
export const serviceMessages: Partial<Record<ClientErrorCode, string>> = {
  UPSTREAM_UNAVAILABLE: "The music service isn't responding. Try again.",
  SERVICE_UNAVAILABLE: 'SOUNIQO is temporarily unavailable. Try again.',
  NETWORK_ERROR: "Can't reach SOUNIQO. Check your connection.",
  UNAUTHENTICATED: 'Log in again to continue.',
  SESSION_REVOKED: 'Log in again to continue.',
};

export function rateLimitedMessage(
  retryAfterSeconds: number | undefined,
): string {
  return retryAfterSeconds === undefined
    ? 'Too many requests. Try again in a moment.'
    : `Too many requests. Try again in ${retryAfterSeconds} ${retryAfterSeconds === 1 ? 'second' : 'seconds'}.`;
}
