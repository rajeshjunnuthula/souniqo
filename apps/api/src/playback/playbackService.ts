import type { PlaybackEventRequest } from '@souniqo/contracts';
import { trackNotFound } from '../catalog/catalogErrors.js';
import { withStorage } from '../common/storage.js';
import { checkEventTime, kindOf, longestListenMs } from './playbackEvent.js';
import { badEventTime, listenedLongerThanTheSong } from './playbackErrors.js';
import type { PlaybackStore } from './playbackStore.js';

export interface PlaybackDeps {
  store: PlaybackStore;
  /** Milliseconds since 1970. */
  clock: () => number;
}

/** Takes in what the player reports. The user always comes from the login, never from the request. */
export class PlaybackService {
  constructor(private readonly deps: PlaybackDeps) {}

  /**
   * Checks the event and saves it. `duplicate` is true when it had been received before, in which
   * case nothing was counted again.
   */
  async record(
    userId: string,
    request: PlaybackEventRequest,
  ): Promise<{ duplicate: boolean }> {
    const { store, clock } = this.deps;
    const occurredAt = new Date(request.occurredAt);
    const timeProblem = checkEventTime(occurredAt, clock());
    if (timeProblem !== 'ok') {
      throw badEventTime(timeProblem);
    }
    const songLengthMs = await withStorage(() =>
      store.trackDuration(request.trackId),
    );
    if (songLengthMs === undefined) {
      throw trackNotFound();
    }
    const kind = kindOf(request);
    if (
      kind.type === 'ended' &&
      kind.listenedMs > longestListenMs(songLengthMs)
    ) {
      throw listenedLongerThanTheSong();
    }
    const outcome = await withStorage(() =>
      store.save({
        userId,
        eventId: request.eventId,
        trackId: request.trackId,
        occurredAt,
        kind,
      }),
    );
    return { duplicate: outcome === 'duplicate' };
  }
}
