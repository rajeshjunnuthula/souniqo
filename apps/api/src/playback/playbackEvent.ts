import {
  listenedMsSlackMs,
  playbackEventMaxAgeMs,
  playbackEventMaxFutureMs,
  type PlaybackEventRequest,
  type PlaybackOutcome,
} from '@souniqo/contracts';

/** What kind of thing happened. A union, so an "ended" event cannot be missing its outcome. */
export type EventKind =
  | { type: 'started' }
  | { type: 'ended'; outcome: PlaybackOutcome; listenedMs: number };

/** An event, checked and ready to be saved. */
export interface EventToSave {
  userId: string;
  eventId: string;
  trackId: string;
  occurredAt: Date;
  kind: EventKind;
}

/** How much to add to a song's counters for one day. */
export interface StatDelta {
  plays: number;
  completions: number;
  skips: number;
  listenedMs: number;
}

/** The kind of an incoming request, without the fields every event shares. */
export function kindOf(request: PlaybackEventRequest): EventKind {
  return request.type === 'started'
    ? { type: 'started' }
    : {
        type: 'ended',
        outcome: request.outcome,
        listenedMs: request.listenedMs,
      };
}

/** What an event adds to the daily counters. A song that merely stopped adds its time and nothing else. */
export function statDeltaFor(kind: EventKind): StatDelta {
  if (kind.type === 'started') {
    return { plays: 1, completions: 0, skips: 0, listenedMs: 0 };
  }
  return {
    plays: 0,
    completions: kind.outcome === 'completed' ? 1 : 0,
    skips: kind.outcome === 'skipped' ? 1 : 0,
    listenedMs: kind.listenedMs,
  };
}

export type EventTimeCheck = 'ok' | 'future' | 'tooOld';

/** Whether an event's time is believable: not ahead of our clock (beyond a little slack), and not too old. */
export function checkEventTime(occurredAt: Date, now: number): EventTimeCheck {
  const age = now - occurredAt.getTime();
  if (age < -playbackEventMaxFutureMs) {
    return 'future';
  }
  return age > playbackEventMaxAgeMs ? 'tooOld' : 'ok';
}

/** The longest a listen of this song can believably have been. */
export function longestListenMs(songLengthMs: number): number {
  return songLengthMs + listenedMsSlackMs;
}
