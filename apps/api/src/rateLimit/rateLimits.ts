import { sharedLimitKey } from './sharedLimitKey.js';

const minuteMs = 60_000;

/**
 * Starting limits, per client IP unless noted. They are deliberately generous for a
 * person and tight for a script. Adjust here, with the tests, when real usage says so.
 *
 * `generateKey: sharedLimitKey` counts a limit in Redis, for every copy of the API together. Only
 * the limits that protect accounts, money or a service's allowance have it, because each count is
 * a Redis command. The others are counted by each copy on its own.
 */
export const rateLimits = {
  /** Every route that has no rule of its own. */
  general: { limit: 120, ttl: minuteMs },
  login: { limit: 10, ttl: minuteMs, generateKey: sharedLimitKey },
  register: { limit: 5, ttl: 10 * minuteMs, generateKey: sharedLimitKey },
  refresh: { limit: 30, ttl: minuteMs },
  /** Catalog calls (per IP). A search costs a call to the music service, so it is the tightest. */
  catalogSearch: { limit: 30, ttl: minuteMs, generateKey: sharedLimitKey },
  catalogTrending: { limit: 30, ttl: minuteMs },
  catalogMood: { limit: 30, ttl: minuteMs },
  catalogTrack: { limit: 60, ttl: minuteMs },
  catalogStream: { limit: 60, ttl: minuteMs },
  /** Library writes (per IP): tighter than the general limit of 120, still far above what a person does by hand. */
  likesWrite: { limit: 60, ttl: minuteMs },
  /**
   * Playback events (per IP): a song makes two, and a browser catching up after being offline sends
   * a burst, so this is the most generous write limit.
   */
  playbackEvents: { limit: 300, ttl: minuteMs },
  /** Creating, renaming, deleting and changing the songs of a playlist (per IP). */
  playlistsWrite: { limit: 60, ttl: minuteMs },
  /** Recommendations (per IP): one set can cost several calls to the music service. */
  recommendations: { limit: 30, ttl: minuteMs },
  /** AI search (per IP): up to five music calls each. The daily limits are settings (see env.ts). */
  aiSearch: { limit: 10, ttl: minuteMs, generateKey: sharedLimitKey },
  /**
   * Per logged-in user, whatever the IP. Every distinct search is kept in Redis for a few hours,
   * so a script making endless unique searches could fill it. Far above what a person does.
   */
  catalogSearchPerUser: { limit: 120, ttl: 60 * minuteMs },
  /**
   * Per account, whatever the IP: stops one account being guessed at from many addresses.
   * (Trade-off: someone else's repeated guesses can briefly lock you out of the login form.)
   */
  loginPerEmail: { limit: 10, ttl: 15 * minuteMs, generateKey: sharedLimitKey },
} as const;

export const loginPerEmailName = 'loginPerEmail';
