import { trackPageSchema, type TrackPage } from '@souniqo/contracts';
import { z } from 'zod';
import type { LogSink } from '../common/logSink.js';
import type { KeyValueStore } from './keyValueStore.js';

export interface CachedPage {
  page: TrackPage;
  ageMs: number;
}

/** What the catalog needs from a page cache. */
export interface PageCache {
  read(key: string): Promise<CachedPage | undefined>;
  write(key: string, page: TrackPage): Promise<void>;
}

const entrySchema = z.object({
  storedAt: z.number().int(),
  page: trackPageSchema,
});

/**
 * Finished result pages in Redis. Every problem here (Redis down, slow, or holding something
 * unreadable) counts as "nothing cached": the cache can make a request faster, never fail it.
 */
export class ResultCache implements PageCache {
  constructor(
    private readonly store: KeyValueStore,
    private readonly now: () => number,
    private readonly keepSeconds: number,
    private readonly log: LogSink,
  ) {}

  async read(key: string): Promise<CachedPage | undefined> {
    let text: string | undefined;
    try {
      text = await this.store.get(key);
    } catch {
      this.log.warn(
        'Catalog cache could not be read; going to the music service.',
      );
      return undefined;
    }
    if (text === undefined) {
      return undefined;
    }
    try {
      const entry = entrySchema.parse(JSON.parse(text));
      return {
        page: entry.page,
        ageMs: Math.max(0, this.now() - entry.storedAt),
      };
    } catch {
      this.log.warn(
        'Catalog cache held an entry that could not be read; ignoring it.',
      );
      return undefined;
    }
  }

  async write(key: string, page: TrackPage): Promise<void> {
    try {
      const entry = { storedAt: this.now(), page };
      await this.store.set(key, JSON.stringify(entry), this.keepSeconds);
    } catch {
      this.log.warn('Catalog cache could not be written.');
    }
  }
}
