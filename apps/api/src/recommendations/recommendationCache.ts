import {
  recommendationsSchema,
  type Recommendations,
} from '@souniqo/contracts';
import type { KeyValueStore } from '../catalog/keyValueStore.js';
import type { LogSink } from '../common/logSink.js';
import { recommendationSettings } from './recommendationSettings.js';

export interface RecommendationCache {
  read(userId: string): Promise<Recommendations | undefined>;
  write(userId: string, value: Recommendations): Promise<void>;
}

/** The user id is part of the key, so nobody can be given someone else's set. */
const keyFor = (userId: string): string => `recommendations:v1:${userId}`;

/** Any problem here (Redis down, slow, or holding something unreadable) counts as "nothing cached". */
export class RedisRecommendationCache implements RecommendationCache {
  constructor(
    private readonly store: KeyValueStore,
    private readonly log: LogSink,
  ) {}

  async read(userId: string): Promise<Recommendations | undefined> {
    try {
      const text = await this.store.get(keyFor(userId));
      return text === undefined
        ? undefined
        : recommendationsSchema.parse(JSON.parse(text));
    } catch {
      this.log.warn('Recommendation cache could not be read; working it out.');
      return undefined;
    }
  }

  async write(userId: string, value: Recommendations): Promise<void> {
    try {
      await this.store.set(
        keyFor(userId),
        JSON.stringify(value),
        recommendationSettings.cacheSeconds,
      );
    } catch {
      this.log.warn('Recommendation cache could not be written.');
    }
  }
}
