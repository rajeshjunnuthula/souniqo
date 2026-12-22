import type { KeyValueStore } from '../catalog/keyValueStore.js';

export interface MonthlyBudgetSettings {
  /** Used in the Redis key, so each provider has its own count. */
  providerName: string;
  /** How long a month's counter lives: a little longer than the month. */
  counterTtlSeconds: number;
}

/** Counts the calls made to a provider this month (UTC), in Redis. */
export class MonthlyRequestBudget {
  constructor(
    private readonly store: KeyValueStore,
    private readonly now: () => number,
    private readonly settings: MonthlyBudgetSettings,
  ) {}

  /**
   * Counts one call and returns how many have been made this month, or undefined if the count
   * could not be kept. A broken counter must never stop the app from working.
   */
  async record(): Promise<number | undefined> {
    try {
      return await this.store.increment(
        this.key(),
        this.settings.counterTtlSeconds,
      );
    } catch {
      return undefined;
    }
  }

  private key(): string {
    const month = new Date(this.now()).toISOString().slice(0, 7);
    return `provider:budget:v1:${this.settings.providerName}:${month}`;
  }
}
