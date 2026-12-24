import type { LibraryApi } from '../api/libraryApi';
import { describeChangeFailure } from './changeFailure';

/** What we know about one song: liked, not liked, or not asked about yet. */
export type LikeState = 'liked' | 'notLiked' | 'unknown';

/** What the page reads. A new object every time something changes. */
export type LikeSnapshot = ReadonlyMap<string, boolean>;

export interface LikeStatesDeps {
  api: Pick<LibraryApi, 'likeStatus' | 'likeTrack' | 'unlikeTrack'>;
  /** Tells the listener something went wrong (shown as a notice). */
  problem: (message: string) => void;
}

/** The API checks at most this many songs at once. */
export const likeStatusBatchSize = 50;

/**
 * Which songs the person has liked, for the hearts on the page. No React in here: the page subscribes.
 *
 * Hearts change at once and are put back (with a notice) if the server refuses. Presses on the same
 * song are sent one at a time, so the last press always wins; a press never races an earlier one.
 */
export class LikeStates {
  private snapshot: LikeSnapshot = new Map();
  private readonly listeners = new Set<() => void>();
  /** What the server last confirmed, to go back to when a change fails. */
  private readonly confirmed = new Map<string, boolean>();
  /** What the listener wants, for songs with a request on the way. */
  private readonly wanted = new Map<string, boolean>();
  private readonly asking = new Set<string>();
  private queued = new Set<string>();
  private scheduled = false;
  /** Bumped by reset, so answers to questions asked before it are thrown away. */
  private generation = 0;

  constructor(private readonly deps: LikeStatesDeps) {}

  getSnapshot = (): LikeSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  stateOf(trackId: string): LikeState {
    const liked = this.snapshot.get(trackId);
    return liked === undefined ? 'unknown' : liked ? 'liked' : 'notLiked';
  }

  /** Asks the server about songs not known yet (a few calls at most, however often this is called). */
  ensure(trackIds: readonly string[]): void {
    for (const id of trackIds) {
      if (
        !this.snapshot.has(id) &&
        !this.asking.has(id) &&
        !this.queued.has(id)
      ) {
        this.queued.add(id);
      }
    }
    if (this.queued.size > 0 && !this.scheduled) {
      this.scheduled = true;
      // Songs offered in the same moment (a whole list rendering) go in the same calls.
      queueMicrotask(() => {
        this.scheduled = false;
        this.askAboutQueued();
      });
    }
  }

  /** The page already knows these (the Liked Songs list is all liked): no need to ask. */
  learn(trackIds: readonly string[], liked: boolean): void {
    const next = new Map(this.snapshot);
    let changed = false;
    for (const id of trackIds) {
      if (!this.wanted.has(id) && next.get(id) !== liked) {
        next.set(id, liked);
        this.confirmed.set(id, liked);
        changed = true;
      }
    }
    if (changed) {
      this.publish(next);
    }
  }

  /** Flips the heart now, and tells the server. Does nothing for a song not known yet. */
  toggle(trackId: string): void {
    const current = this.snapshot.get(trackId);
    if (current === undefined) {
      return;
    }
    const next = new Map(this.snapshot);
    next.set(trackId, !current);
    this.wanted.set(trackId, !current);
    this.publish(next);
    if (!this.asking.has(trackId)) {
      void this.send(trackId, this.generation);
    }
  }

  /** Forgets everything (when the listener logs out). */
  reset(): void {
    this.generation += 1;
    this.confirmed.clear();
    this.wanted.clear();
    this.asking.clear();
    this.queued = new Set();
    this.publish(new Map());
  }

  private askAboutQueued(): void {
    const ids = [...this.queued];
    this.queued = new Set();
    const generation = this.generation;
    for (let start = 0; start < ids.length; start += likeStatusBatchSize) {
      void this.askBatch(
        ids.slice(start, start + likeStatusBatchSize),
        generation,
      );
    }
  }

  private async askBatch(ids: string[], generation: number): Promise<void> {
    for (const id of ids) {
      this.asking.add(id);
    }
    try {
      const liked = new Set(await this.deps.api.likeStatus(ids));
      if (generation !== this.generation) {
        return;
      }
      const next = new Map(this.snapshot);
      for (const id of ids) {
        // A heart the listener has already pressed knows better than an older answer.
        if (!this.wanted.has(id)) {
          next.set(id, liked.has(id));
          this.confirmed.set(id, liked.has(id));
        }
      }
      this.publish(next);
    } catch {
      // The hearts stay "unknown" and are asked about again the next time the list shows them.
    } finally {
      if (generation === this.generation) {
        for (const id of ids) {
          this.asking.delete(id);
        }
      }
    }
  }

  /** Sends what the listener wants until the server has it (presses made meanwhile are folded in). */
  private async send(trackId: string, generation: number): Promise<void> {
    this.asking.add(trackId);
    try {
      let sent = this.wanted.get(trackId);
      while (sent !== undefined) {
        if (sent) {
          await this.deps.api.likeTrack(trackId);
        } else {
          await this.deps.api.unlikeTrack(trackId);
        }
        if (generation !== this.generation) {
          return;
        }
        this.confirmed.set(trackId, sent);
        const latest = this.wanted.get(trackId);
        if (latest === sent) {
          this.wanted.delete(trackId);
          sent = undefined;
        } else {
          sent = latest;
        }
      }
    } catch (error) {
      if (generation !== this.generation) {
        return;
      }
      this.putBack(trackId);
      this.deps.problem(describeChangeFailure(error));
    } finally {
      if (generation === this.generation) {
        this.asking.delete(trackId);
      }
    }
  }

  private putBack(trackId: string): void {
    this.wanted.delete(trackId);
    const next = new Map(this.snapshot);
    const before = this.confirmed.get(trackId);
    if (before === undefined) {
      next.delete(trackId);
    } else {
      next.set(trackId, before);
    }
    this.publish(next);
  }

  private publish(next: LikeSnapshot): void {
    this.snapshot = next;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
