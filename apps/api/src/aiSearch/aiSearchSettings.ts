const daySeconds = 24 * 60 * 60;

export const aiSearchSettings = {
  /** Gemini usually answers in about a second. Past this, a normal search is the better answer. */
  timeoutMs: 5000,
  /** Plenty for three short phrases, a genre and a mood; stops a runaway answer. */
  maxOutputTokens: 200,
  /** The same sentence means the same thing next week, so asking again would be a waste. */
  cacheSeconds: 7 * daySeconds,
  /** A little over a day, so a counter outlives the day it counts. */
  counterTtlSeconds: 2 * daySeconds,
  /** After this many failures in a row, stop asking for a while. */
  breaker: { failureThreshold: 3, openMs: 60_000 },
} as const;
