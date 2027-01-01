import {
  listenedMsSlackMs,
  type PlaybackOutcome,
  type Track,
} from '@souniqo/contracts';

/** A listen that is over: which song, how it ended, and for how long it was really playing. */
export interface ListenEnd {
  track: Track;
  outcome: PlaybackOutcome;
  listenedMs: number;
}

interface Listen {
  track: Track;
  /** Time counted so far, not including the stretch that is running. */
  listenedMs: number;
  /** When the audio last started making sound; nothing while it is paused, buffering or broken. */
  playingSince: number | undefined;
}

/**
 * Counts how long one song was really listened to. The clock runs only while the audio is playing:
 * pausing, buffering and an audio error stop it, and seeking does not change it (it measures time,
 * not position). No React and no audio element in here, so it is tested with a made-up clock.
 */
export class ListenTracker {
  private listen: Listen | undefined;

  /** `now` is milliseconds since 1970. */
  constructor(private readonly now: () => number) {}

  /** A listen of `track` begins, with the audio playing now. A listen still open is dropped, not reported. */
  begin(track: Track): void {
    this.listen = { track, listenedMs: 0, playingSince: this.now() };
  }

  /** The audio is playing (again). Does nothing when there is no listen, or the clock already runs. */
  resume(): void {
    if (this.listen !== undefined && this.listen.playingSince === undefined) {
      this.listen.playingSince = this.now();
    }
  }

  /** The audio stopped making sound: what has been listened so far is kept. */
  pause(): void {
    const { listen } = this;
    if (listen?.playingSince === undefined) {
      return;
    }
    // A clock that jumped backwards adds nothing, never a negative time.
    listen.listenedMs += Math.max(0, this.now() - listen.playingSince);
    listen.playingSince = undefined;
  }

  /**
   * Ends the listen and says how it went, or answers nothing when there is no listen. The time can
   * never be longer than the song plus a little slack, which is what the API accepts.
   */
  end(outcome: PlaybackOutcome): ListenEnd | undefined {
    this.pause();
    const { listen } = this;
    this.listen = undefined;
    if (listen === undefined) {
      return undefined;
    }
    const longest = listen.track.durationMs + listenedMsSlackMs;
    return {
      track: listen.track,
      outcome,
      listenedMs: Math.min(Math.max(0, Math.round(listen.listenedMs)), longest),
    };
  }
}
