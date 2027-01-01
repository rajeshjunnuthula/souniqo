import type { PlaybackEventRequest, Track } from '@souniqo/contracts';
import { playbackEventRequestSchema } from '@souniqo/contracts';
import type { ListenEnd } from '../player/listenTracker';
import type { StorageLike } from '../player/volumeStorage';
import {
  defaultRetrySettings,
  handlingOf,
  isServerChoke,
  retryDelayMs,
  type RetrySettings,
} from './failureHandling';
import { Outbox, type OutboxEntry } from './outbox';

export interface PlaybackReporterDeps {
  /** Sends one event to the API. Rejects with an `ApiError` when it is not accepted. */
  send: (event: PlaybackEventRequest) => Promise<unknown>;
  storage: StorageLike | undefined;
  /** Milliseconds since 1970. */
  now: () => number;
  /** A fresh random UUID. */
  newId: () => string;
  /** Runs `run` after `delayMs`; returns a function that cancels it. */
  setTimer: (run: () => void, delayMs: number) => () => void;
  retry?: RetrySettings;
}

/**
 * Tells the API what the player did, without ever getting in its way. Each event goes into an
 * outbox kept in the browser and is sent one at a time, in order. An event that is not accepted
 * stays there and is tried again (1 s, 2 s, 4 s, up to a minute); one that can never be accepted is
 * dropped so it cannot block the rest. Closing the tab or going offline loses nothing.
 *
 * Every event belongs to the person who was logged in when it happened, and is only ever sent by
 * that person's account: if someone else logs in on the same browser, it waits for its owner.
 */
export class PlaybackReporter {
  private readonly outbox: Outbox;
  private readonly retry: RetrySettings;
  private userId: string | undefined;
  private sending = false;
  private failures = 0;
  private cancelTimer: (() => void) | undefined;
  /** The server said this person is not logged in: wait for a login instead of asking again. */
  private held = false;
  private disposed = false;

  constructor(private readonly deps: PlaybackReporterDeps) {
    this.outbox = new Outbox(deps.storage, deps.now);
    this.retry = deps.retry ?? defaultRetrySettings;
  }

  /** Who is logged in now, or nobody. Events of anyone else are kept but not sent. */
  setUser(userId: string | undefined): void {
    if (userId === this.userId) {
      return;
    }
    this.userId = userId;
    this.held = false;
    this.failures = 0;
    this.stopWaiting();
    this.kick();
  }

  /** A song started playing. */
  trackStarted(track: Track): void {
    this.enqueue({
      type: 'started',
      eventId: this.deps.newId(),
      trackId: track.id,
      occurredAt: this.occurredAt(),
    });
  }

  /** A listen is over. */
  listenEnded(end: ListenEnd): void {
    this.enqueue({
      type: 'ended',
      eventId: this.deps.newId(),
      trackId: end.track.id,
      occurredAt: this.occurredAt(),
      outcome: end.outcome,
      listenedMs: end.listenedMs,
    });
  }

  /** Try now (the browser came back online, or the page was shown again), without waiting out a pause. */
  flush(): void {
    this.held = false;
    this.stopWaiting();
    this.kick();
  }

  dispose(): void {
    this.disposed = true;
    this.stopWaiting();
  }

  private occurredAt(): string {
    return new Date(this.deps.now()).toISOString();
  }

  private enqueue(event: unknown): void {
    const { userId } = this;
    const checked = playbackEventRequestSchema.safeParse(event);
    // With nobody logged in there is nobody to credit; an event that fails our own check would only
    // be refused by the server.
    if (userId === undefined || !checked.success) {
      return;
    }
    this.outbox.update((entries) => [
      ...entries,
      { userId, attempts: 0, event: checked.data },
    ]);
    this.kick();
  }

  private stopWaiting(): void {
    this.cancelTimer?.();
    this.cancelTimer = undefined;
  }

  /** Sends the oldest waiting event of the logged-in person, unless something is already going on. */
  private kick(): void {
    const { userId } = this;
    if (
      this.disposed ||
      userId === undefined ||
      this.sending ||
      this.held ||
      this.cancelTimer !== undefined
    ) {
      return;
    }
    const entry = this.outbox.load().find((item) => item.userId === userId);
    if (entry === undefined) {
      return;
    }
    this.sending = true;
    this.deps.send(entry.event).then(
      () => {
        this.sending = false;
        this.failures = 0;
        this.remove(entry);
        this.kick();
      },
      (error: unknown) => {
        this.sending = false;
        this.handleFailure(entry, error);
      },
    );
  }

  private remove(entry: OutboxEntry): void {
    this.outbox.update((entries) =>
      entries.filter(
        (item) =>
          item.userId !== entry.userId ||
          item.event.eventId !== entry.event.eventId,
      ),
    );
  }

  private handleFailure(entry: OutboxEntry, error: unknown): void {
    if (this.disposed) {
      return;
    }
    switch (handlingOf(error)) {
      case 'drop':
        this.remove(entry);
        this.kick();
        return;
      case 'hold':
        this.held = true;
        return;
      case 'retry':
        this.scheduleRetry(entry, error);
    }
  }

  private scheduleRetry(entry: OutboxEntry, error: unknown): void {
    if (isServerChoke(error)) {
      const attempts = entry.attempts + 1;
      if (attempts >= this.retry.maxServerChokes) {
        // The server chokes on this very event: let it go so the ones behind it can get through.
        this.remove(entry);
        this.kick();
        return;
      }
      this.outbox.update((entries) =>
        entries.map((item) =>
          item.userId === entry.userId &&
          item.event.eventId === entry.event.eventId
            ? { ...item, attempts }
            : item,
        ),
      );
    }
    this.failures += 1;
    this.cancelTimer = this.deps.setTimer(
      () => {
        this.cancelTimer = undefined;
        this.kick();
      },
      retryDelayMs(this.failures, error, this.retry),
    );
  }
}
