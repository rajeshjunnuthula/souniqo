import { createHash } from 'node:crypto';
import type { KeyValueStore } from '../catalog/keyValueStore.js';
import type { LogSink } from '../common/logSink.js';
import { aiSearchSettings } from './aiSearchSettings.js';
import { interpretationSchema, type Interpretation } from './interpretation.js';

/**
 * Remembers what sentences mean. Shared by everyone, because the answer depends on the sentence
 * alone. Only a hash of the sentence is kept. Any Redis problem counts as "not remembered".
 */
export class InterpretationCache {
  constructor(
    private readonly store: KeyValueStore,
    /** Part of the key, so a new model starts afresh. */
    private readonly model: string,
    private readonly log: LogSink,
  ) {}

  async read(text: string): Promise<Interpretation | undefined> {
    try {
      const saved = await this.store.get(this.keyFor(text));
      return saved === undefined
        ? undefined
        : interpretationSchema.parse(JSON.parse(saved));
    } catch {
      this.log.warn('AI search: the saved answer could not be read.');
      return undefined;
    }
  }

  async write(text: string, value: Interpretation): Promise<void> {
    try {
      await this.store.set(
        this.keyFor(text),
        JSON.stringify(value),
        aiSearchSettings.cacheSeconds,
      );
    } catch {
      this.log.warn('AI search: the answer could not be saved.');
    }
  }

  private keyFor(text: string): string {
    const hash = createHash('sha256')
      .update(text.normalize('NFKC').toLowerCase())
      .digest('hex');
    return `aiSearch:meaning:v2:${this.model}:${hash}`;
  }
}
