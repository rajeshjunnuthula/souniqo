export interface CatalogSettings {
  /** How long a search page counts as fresh. */
  searchFreshSeconds: number;
  /** How long a trending page counts as fresh. */
  trendingFreshSeconds: number;
  /**
   * How long an old page is kept, to serve if the music service is down. Kept short on purpose:
   * every distinct search is a cache entry, so this bounds how much Redis memory searches can use.
   */
  staleKeepSeconds: number;
  /** A stored track older than this is refreshed from the provider when someone asks for it. */
  trackRefreshAfterMs: number;
  /** What we tell the player about a play link's life. The real one is about 15 minutes. */
  streamLinkLifetimeSeconds: number;
  /** The furthest result we will page to. Bounds the cost of paging. */
  maxOffset: number;
}

const hourMs = 60 * 60 * 1000;

export const defaultCatalogSettings: CatalogSettings = {
  searchFreshSeconds: 60,
  trendingFreshSeconds: 120,
  staleKeepSeconds: 6 * 60 * 60,
  trackRefreshAfterMs: 12 * hourMs,
  streamLinkLifetimeSeconds: 10 * 60,
  maxOffset: 500,
};
