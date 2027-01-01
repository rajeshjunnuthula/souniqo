import {
  playbackEventMaxAgeMs,
  playbackEventRequestSchema,
  type PlaybackEventRequest,
} from '@souniqo/contracts';
import type { StorageLike } from '../player/volumeStorage';

export const outboxStorageKey = 'souniqo.playbackOutbox.v1';

/** At most this many events wait in the browser; when there are more, the oldest are let go. */
export const outboxMaxEntries = 200;

/** One event waiting to be sent, and whose it is. Only that person's account may ever send it. */
export interface OutboxEntry {
  userId: string;
  /** How many times the server answered "500" to this very event. */
  attempts: number;
  event: PlaybackEventRequest;
}

/** One field of an object that came from saved text, with nothing assumed about its type. */
function fieldOf(value: object, name: string): unknown {
  return name in value ? Reflect.get(value, name) : undefined;
}

function entryFrom(value: unknown): OutboxEntry | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const userId = fieldOf(value, 'userId');
  const attempts = fieldOf(value, 'attempts');
  const parsed = playbackEventRequestSchema.safeParse(fieldOf(value, 'event'));
  if (
    typeof userId !== 'string' ||
    userId === '' ||
    typeof attempts !== 'number' ||
    !Number.isInteger(attempts) ||
    attempts < 0 ||
    !parsed.success
  ) {
    return undefined;
  }
  return { userId, attempts, event: parsed.data };
}

/** The entries worth keeping: not too old (the API would refuse them), and no more than the limit. */
export function tidy(
  entries: readonly OutboxEntry[],
  now: number,
): OutboxEntry[] {
  const fresh = entries.filter(
    (entry) =>
      now - Date.parse(entry.event.occurredAt) <= playbackEventMaxAgeMs,
  );
  return fresh.slice(Math.max(0, fresh.length - outboxMaxEntries));
}

/** Reads saved text back into entries. Anything damaged is left out; nothing here ever throws. */
export function parseOutbox(text: string | null, now: number): OutboxEntry[] {
  if (text === null) {
    return [];
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) {
    return [];
  }
  const entries: OutboxEntry[] = [];
  const items: readonly unknown[] = value;
  for (const item of items) {
    const entry = entryFrom(item);
    if (entry !== undefined) {
      entries.push(entry);
    }
  }
  return tidy(entries, now);
}

/**
 * The events waiting to be sent, kept in the browser so closing the tab or going offline loses
 * nothing. Every change reads what is saved first, so two tabs add to the same list instead of one
 * erasing the other's. If the browser will not let us save, the list lives in memory for as long as
 * the page is open.
 */
export class Outbox {
  private memory: OutboxEntry[] = [];
  /** False after a save failed: what is in memory is then newer than what is saved, so it wins. */
  private savedCopyIsCurrent = true;

  constructor(
    private readonly storage: StorageLike | undefined,
    private readonly now: () => number,
  ) {}

  load(): OutboxEntry[] {
    if (!this.savedCopyIsCurrent) {
      return this.memory;
    }
    try {
      const text = this.storage?.getItem(outboxStorageKey);
      if (text !== undefined) {
        this.memory = parseOutbox(text, this.now());
      }
    } catch {
      // Storage is blocked: carry on with the copy in memory.
    }
    return this.memory;
  }

  /** Reads, applies `change`, tidies, and saves. Returns the new list. */
  update(change: (entries: OutboxEntry[]) => OutboxEntry[]): OutboxEntry[] {
    this.memory = tidy(change([...this.load()]), this.now());
    try {
      this.storage?.setItem(outboxStorageKey, JSON.stringify(this.memory));
      this.savedCopyIsCurrent = true;
    } catch {
      // Full or blocked: the copy in memory still works for this visit, and is the one to trust.
      this.savedCopyIsCurrent = false;
    }
    return this.memory;
  }
}
