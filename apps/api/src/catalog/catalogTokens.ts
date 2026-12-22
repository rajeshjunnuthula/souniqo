/** The per-user search limiter. Only the catalog uses it, so the token lives beside the catalog. */
export const searchLimiterToken = Symbol('catalogSearchLimiter');
