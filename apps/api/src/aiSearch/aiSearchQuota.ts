import type { AiSearchFallbackReason } from '@souniqo/contracts';
import type { KeyValueStore } from '../catalog/keyValueStore.js';
import { aiSearchSettings } from './aiSearchSettings.js';

export interface DailyLimits {
  perPerson: number;
  /** For everyone together, so the app stays inside its free allowance. */
  total: number;
}

/** Counts the questions put to the AI each day (UTC), in Redis. */
export class AiSearchQuota {
  constructor(
    private readonly store: KeyValueStore,
    private readonly now: () => number,
    private readonly limits: DailyLimits,
  ) {}

  /**
   * Uses up one question. Returns why not, or undefined when it may be asked. The person is counted
   * first, so someone past their own limit cannot use up everybody else's. When the count cannot
   * be kept the answer is no: normal search works, and the allowance stays safe.
   */
  async take(userId: string): Promise<AiSearchFallbackReason | undefined> {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    try {
      if ((await this.count(`${day}:user:${userId}`)) > this.limits.perPerson) {
        return 'personalLimit';
      }
      if ((await this.count(`${day}:all`)) > this.limits.total) {
        return 'appLimit';
      }
      return undefined;
    } catch {
      return 'unavailable';
    }
  }

  private count(name: string): Promise<number> {
    return this.store.increment(
      `aiSearch:count:v1:${name}`,
      aiSearchSettings.counterTtlSeconds,
    );
  }
}
