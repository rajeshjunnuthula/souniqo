const minuteMs = 60_000;

/**
 * Starting limits, per client IP unless noted. They are deliberately generous for a
 * person and tight for a script. Adjust here, with the tests, when real usage says so.
 */
export const rateLimits = {
  /** Every route that has no rule of its own. */
  general: { limit: 120, ttl: minuteMs },
  login: { limit: 10, ttl: minuteMs },
  register: { limit: 5, ttl: 10 * minuteMs },
  refresh: { limit: 30, ttl: minuteMs },
  /**
   * Per account, whatever the IP: stops one account being guessed at from many addresses.
   * (Trade-off: someone else's repeated guesses can briefly lock you out of the login form.)
   */
  loginPerEmail: { limit: 10, ttl: 15 * minuteMs },
} as const;

export const loginPerEmailName = 'loginPerEmail';
