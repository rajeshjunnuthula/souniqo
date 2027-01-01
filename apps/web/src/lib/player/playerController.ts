import type { PlaybackOutcome, StreamLink, Track } from '@souniqo/contracts';
import { isAbortError } from '../api/apiError';
import { ListenTracker, type ListenEnd } from './listenTracker';
import { describeFailure } from './playbackFailure';
import type { PlaybackStatus } from './playbackStatus';

export type AudioEventName =
  | 'playing'
  | 'pause'
  | 'waiting'
  | 'ended'
  | 'error'
  | 'timeupdate'
  | 'durationchange'
  | 'loadedmetadata';

/** The part of an `<audio>` element the player uses. A real element fits; tests pass a fake. */
export interface AudioLike {
  src: string;
  currentTime: number;
  readonly duration: number;
  /** The file played to its end. */
  readonly ended: boolean;
  volume: number;
  play(): Promise<void>;
  pause(): void;
  addEventListener(type: AudioEventName, listener: () => void): void;
  removeEventListener(type: AudioEventName, listener: () => void): void;
}

export interface PlayerSettings {
  /** A play link is renewed this long before it runs out. */
  refreshMarginMs: number;
  /** "Previous" restarts the track when it is further along than this. */
  restartAfterSeconds: number;
  /** After this many unavailable tracks in a row the player stops instead of skipping on. */
  maxConsecutiveSkips: number;
}

export const defaultPlayerSettings: PlayerSettings = {
  refreshMarginMs: 30_000,
  restartAfterSeconds: 3,
  maxConsecutiveSkips: 3,
};

export interface PlayerDeps {
  audio: AudioLike;
  /** Asks the API for a fresh play link. Must reject with an abort error when `signal` aborts. */
  fetchLink: (trackId: string, signal: AbortSignal) => Promise<StreamLink>;
  /** Milliseconds since 1970. */
  now: () => number;
  settings?: PlayerSettings;
  /**
   * Called once each time a song really starts playing: when it was chosen or came next, not when it
   * resumes, recovers from an audio error or restarts on a new play link. Must not throw (if it does,
   * the music carries on).
   */
  onTrackStarted?: (track: Track) => void;
  /**
   * Called once when a listen is over: the song finished, the listener moved on, or the player
   * stopped (logout, tab closed). Says how long the song was really playing. A song that was skipped
   * before it began playing has no listen, so nothing is reported for it. Must not throw (if it
   * does, the music carries on).
   */
  onListenEnded?: (end: ListenEnd) => void;
}

/** What the page shows. A new object every time something that is shown changes. */
export interface PlayerSnapshot {
  queue: readonly Track[];
  currentTrack: Track | undefined;
  status: PlaybackStatus;
  /** A problem or a notice for the listener. */
  message: string | undefined;
  /** 0 (silent) to 1. */
  volume: number;
  canPrevious: boolean;
  canNext: boolean;
}

/** Where the track is. Kept apart because it changes about four times a second. */
export interface PositionSnapshot {
  positionSeconds: number;
  durationSeconds: number;
}

export const idleSnapshot: PlayerSnapshot = {
  queue: [],
  currentTrack: undefined,
  status: 'idle',
  message: undefined,
  volume: 1,
  canPrevious: false,
  canNext: false,
};

export const idlePosition: PositionSnapshot = {
  positionSeconds: 0,
  durationSeconds: 0,
};

interface Core {
  queue: readonly Track[];
  index: number | undefined;
  status: PlaybackStatus;
  message: string | undefined;
  volume: number;
}

const millisecondsPerSecond = 1000;
const playbackFailedMessage = 'Playback failed. Try again.';
const pressPlayMessage = 'Press play to start.';
const tooManySkipsMessage = "Several tracks in a row aren't available.";

const audioEvents: readonly AudioEventName[] = [
  'playing',
  'pause',
  'waiting',
  'ended',
  'error',
  'timeupdate',
  'durationchange',
  'loadedmetadata',
];

const clamp = (value: number, low: number, high: number): number =>
  Math.min(Math.max(value, low), high);

/**
 * Plays a queue of tracks through one audio element. No React in here: the page subscribes to it.
 *
 * Play links are short-lived and never kept: one is asked for each time a track starts, when a
 * paused track is resumed after its link ran out, and once more if the audio fails midway.
 */
export class PlayerController {
  private readonly audio: AudioLike;
  private readonly settings: PlayerSettings;
  private core: Core = {
    queue: [],
    index: undefined,
    status: 'idle',
    message: undefined,
    volume: 1,
  };
  private snapshot: PlayerSnapshot = idleSnapshot;
  private position: PositionSnapshot = idlePosition;
  private readonly stateListeners = new Set<() => void>();
  private readonly positionListeners = new Set<() => void>();

  // Bookkeeping that is not shown.
  /** Bumped whenever a new start replaces the old one, so late answers can tell they are stale. */
  private generation = 0;
  private pendingLink: AbortController | undefined;
  /** The audio element holds a play link (so pausing, seeking and resuming work on it). */
  private hasSource = false;
  private linkExpiresAt = 0;
  /** Where to jump to once the new link's file is ready. */
  private resumeAtSeconds = 0;
  /** A replacement link was fetched after an audio error and has not played yet. */
  private recovering = false;
  private consecutiveSkips = 0;
  /** A song was started on purpose and has not yet been reported as playing. */
  private pendingReport = false;
  private readonly onTrackStarted: ((track: Track) => void) | undefined;
  private readonly onListenEnded: ((end: ListenEnd) => void) | undefined;
  private readonly listens: ListenTracker;

  private readonly handlers: Record<AudioEventName, () => void> = {
    playing: () => {
      this.reportStart();
      this.listens.resume();
      this.recovering = false;
      this.consecutiveSkips = 0;
      this.update({ status: 'playing', message: undefined });
    },
    pause: () => {
      this.listens.pause();
      // At the end of a track browsers send "pause" and then "ended"; "ended" does the work.
      if (this.core.status === 'playing' && !this.audio.ended) {
        this.update({ status: 'paused' });
      }
    },
    waiting: () => {
      this.listens.pause();
      if (this.core.status === 'playing') {
        this.update({ status: 'loading' });
      }
    },
    ended: () => {
      this.listens.pause();
      this.handleEnded();
    },
    error: () => {
      this.listens.pause();
      if (this.hasSource) {
        this.handleAudioError();
      }
    },
    timeupdate: () => {
      this.setPosition(this.audio.currentTime, this.position.durationSeconds);
    },
    durationchange: () => {
      this.setPosition(this.position.positionSeconds, this.knownDuration());
    },
    loadedmetadata: () => {
      this.applyResume();
      this.setPosition(this.audio.currentTime, this.knownDuration());
    },
  };

  constructor(deps: PlayerDeps) {
    this.audio = deps.audio;
    this.fetchLink = deps.fetchLink;
    this.now = deps.now;
    this.settings = deps.settings ?? defaultPlayerSettings;
    this.onTrackStarted = deps.onTrackStarted;
    this.onListenEnded = deps.onListenEnded;
    this.listens = new ListenTracker(deps.now);
    for (const name of audioEvents) {
      this.audio.addEventListener(name, this.handlers[name]);
    }
  }

  private readonly fetchLink: PlayerDeps['fetchLink'];
  private readonly now: PlayerDeps['now'];

  // Reading --------------------------------------------------------------------------------

  getSnapshot = (): PlayerSnapshot => this.snapshot;
  getPosition = (): PositionSnapshot => this.position;

  subscribe = (listener: () => void): (() => void) => {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  };

  subscribePosition = (listener: () => void): (() => void) => {
    this.positionListeners.add(listener);
    return () => {
      this.positionListeners.delete(listener);
    };
  };

  // Commands -------------------------------------------------------------------------------

  /** Plays `tracks[index]` with the rest of the list as the queue. On the loaded track it pauses or resumes instead. */
  playFrom(tracks: readonly Track[], index: number): void {
    const track = tracks[index];
    if (track === undefined) {
      return;
    }
    if (this.currentTrack()?.id === track.id) {
      this.toggle();
      return;
    }
    this.core = { ...this.core, queue: [...tracks] };
    this.consecutiveSkips = 0;
    this.startSong(index, 'skipped');
  }

  toggle(): void {
    const { index, status } = this.core;
    if (index === undefined) {
      return;
    }
    switch (status) {
      case 'idle':
        return;
      case 'playing':
        this.audio.pause();
        this.listens.pause();
        this.update({ status: 'paused' });
        return;
      case 'loading':
        this.pauseWhileLoading();
        return;
      case 'paused':
        this.resume(index);
        return;
      case 'error':
        this.begin(index, this.position.positionSeconds, false);
        return;
    }
  }

  next(): void {
    const { index, queue } = this.core;
    if (index !== undefined && index + 1 < queue.length) {
      this.consecutiveSkips = 0;
      this.startSong(index + 1, 'skipped');
    }
  }

  /** Restarts the track when it is well under way; otherwise goes back one. */
  previous(): void {
    const { index } = this.core;
    if (index === undefined) {
      return;
    }
    if (
      index > 0 &&
      this.position.positionSeconds <= this.settings.restartAfterSeconds
    ) {
      this.startSong(index - 1, 'skipped');
      return;
    }
    this.seek(0);
  }

  seek(seconds: number): void {
    const { index, status } = this.core;
    if (index === undefined || status === 'idle') {
      return;
    }
    const target = clamp(seconds, 0, this.position.durationSeconds || seconds);
    this.setPosition(target, this.position.durationSeconds);
    if (this.hasSource && !this.linkIsExpired()) {
      this.audio.currentTime = target;
      return;
    }
    // The link ran out: a new one is fetched when playing resumes, from this spot.
    if (status === 'playing' || status === 'loading') {
      this.begin(index, target, false);
    }
  }

  setVolume(volume: number): void {
    const value = clamp(volume, 0, 1);
    this.audio.volume = value;
    this.update({ volume: value });
  }

  /** Stops everything and forgets the queue (for example when the listener logs out). */
  stop(): void {
    this.endListen('stopped');
    this.pendingReport = false;
    this.cancelPending();
    this.audio.pause();
    this.audio.src = '';
    this.hasSource = false;
    this.recovering = false;
    this.core = {
      ...this.core,
      queue: [],
      index: undefined,
      status: 'idle',
      message: undefined,
    };
    this.setPosition(0, 0);
    this.publish();
  }

  /**
   * Ends the listen that is going on, as "stopped", without touching the queue or the audio. For when
   * the page is going away: the music may or may not carry on, but what was heard so far is on record.
   */
  endCurrentListen(): void {
    this.endListen('stopped');
  }

  dispose(): void {
    this.stop();
    for (const name of audioEvents) {
      this.audio.removeEventListener(name, this.handlers[name]);
    }
    this.stateListeners.clear();
    this.positionListeners.clear();
  }

  // Starting a track -----------------------------------------------------------------------

  /**
   * Starts a song on purpose (chosen, or the next one): it will be reported once it really plays.
   * `endingPrevious` says how the listen of the song before it ended, or nothing when that was
   * already dealt with (it finished).
   */
  private startSong(
    index: number,
    endingPrevious: PlaybackOutcome | undefined,
  ): void {
    if (endingPrevious !== undefined) {
      this.endListen(endingPrevious);
    }
    this.pendingReport = true;
    this.begin(index, 0, false);
  }

  /** The song that was started on purpose is playing now: its listen begins, and it is reported. */
  private reportStart(): void {
    if (!this.pendingReport) {
      return;
    }
    this.pendingReport = false;
    const track = this.currentTrack();
    if (track === undefined) {
      return;
    }
    this.listens.begin(track);
    if (this.onTrackStarted === undefined) {
      return;
    }
    try {
      this.onTrackStarted(track);
    } catch {
      // Keeping a note of what was played must never interrupt the music.
    }
  }

  private endListen(outcome: PlaybackOutcome): void {
    const end = this.listens.end(outcome);
    if (end === undefined || this.onListenEnded === undefined) {
      return;
    }
    try {
      this.onListenEnded(end);
    } catch {
      // Same rule: reporting must never interrupt the music.
    }
  }

  /** Starts `queue[index]` from `fromSeconds`: asks for a play link, then plays. */
  private begin(index: number, fromSeconds: number, isRecovery: boolean): void {
    const track = this.core.queue[index];
    if (track === undefined) {
      return;
    }
    this.cancelPending();
    // The old sound stops now, not when the new link arrives some moments later.
    this.audio.pause();
    this.listens.pause();
    const generation = this.generation;
    const pending = new AbortController();
    this.pendingLink = pending;
    this.hasSource = false;
    this.recovering = isRecovery;
    this.core = {
      ...this.core,
      index,
      status: 'loading',
      message: isRecovery ? this.core.message : undefined,
    };
    this.setPosition(fromSeconds, track.durationMs / millisecondsPerSecond);
    this.publish();
    void this.startWithLink(
      track,
      index,
      fromSeconds,
      generation,
      pending.signal,
    );
  }

  private async startWithLink(
    track: Track,
    index: number,
    fromSeconds: number,
    generation: number,
    signal: AbortSignal,
  ): Promise<void> {
    let link: StreamLink;
    try {
      link = await this.fetchLink(track.id, signal);
    } catch (error) {
      if (generation === this.generation && !isAbortError(error)) {
        this.handleLinkFailure(error, index);
      }
      return;
    }
    if (generation !== this.generation) {
      return;
    }
    // A date that cannot be read counts as already expired, so the link is renewed rather than trusted.
    const expiresAt = Date.parse(link.expiresAt);
    this.linkExpiresAt = Number.isNaN(expiresAt) ? 0 : expiresAt;
    this.resumeAtSeconds = fromSeconds;
    this.hasSource = true;
    this.audio.src = link.url;
    try {
      await this.audio.play();
    } catch (error) {
      // A newer start interrupting this one is normal; a refusal to autoplay is not.
      if (generation === this.generation && !isAbortError(error)) {
        this.update({ status: 'paused', message: pressPlayMessage });
      }
    }
  }

  private cancelPending(): void {
    this.generation += 1;
    this.pendingLink?.abort();
    this.pendingLink = undefined;
  }

  // Failures and the end of a track --------------------------------------------------------

  private handleLinkFailure(error: unknown, index: number): void {
    const failure = describeFailure(error);
    const { queue } = this.core;
    const skippedTrack = queue[index];
    if (
      failure.skipTrack &&
      index + 1 < queue.length &&
      skippedTrack !== undefined
    ) {
      this.consecutiveSkips += 1;
      if (this.consecutiveSkips > this.settings.maxConsecutiveSkips) {
        this.update({ status: 'error', message: tooManySkipsMessage });
        return;
      }
      // A song that broke midway ends its listen here; a song that never played has none.
      this.startSong(index + 1, 'stopped');
      this.update({
        message: `"${skippedTrack.title}" isn't available. Skipped to the next track.`,
      });
      return;
    }
    this.update({ status: 'error', message: failure.message });
  }

  /** The audio broke midway (often because the link ran out): one new link, then carry on from the same spot. */
  private handleAudioError(): void {
    const { index } = this.core;
    if (index === undefined) {
      return;
    }
    if (this.core.status === 'paused') {
      // Nobody is listening right now: do not start the music again, just get a new link on resume.
      this.setPosition(this.audio.currentTime, this.position.durationSeconds);
      this.hasSource = false;
      return;
    }
    if (this.recovering) {
      this.hasSource = false;
      this.update({ status: 'error', message: playbackFailedMessage });
      return;
    }
    // If the file never loaded, the jump it was about to make is still the place to go back to.
    const placeToReturnTo =
      this.resumeAtSeconds > 0 ? this.resumeAtSeconds : this.audio.currentTime;
    this.begin(index, placeToReturnTo, true);
  }

  private handleEnded(): void {
    const { index, queue } = this.core;
    if (index === undefined) {
      return;
    }
    this.endListen('completed');
    if (index + 1 < queue.length) {
      this.startSong(index + 1, undefined);
      return;
    }
    // The last track finished: stay on it, ready to play again from the start. Playing it again is a
    // new listen.
    this.pendingReport = true;
    this.hasSource = false;
    this.setPosition(0, this.position.durationSeconds);
    this.update({ status: 'paused' });
  }

  // Pausing and resuming -------------------------------------------------------------------

  private pauseWhileLoading(): void {
    this.listens.pause();
    if (this.hasSource) {
      this.audio.pause();
      this.update({ status: 'paused' });
      return;
    }
    // Still waiting for a link: stop waiting, and remember to ask again on resume.
    this.cancelPending();
    this.audio.pause();
    this.update({ status: 'paused' });
  }

  private resume(index: number): void {
    if (!this.hasSource || this.linkIsExpired()) {
      this.begin(index, this.position.positionSeconds, false);
      return;
    }
    this.update({ status: 'playing', message: undefined });
    this.audio.play().catch(() => {
      this.update({ status: 'paused', message: pressPlayMessage });
    });
  }

  // Helpers --------------------------------------------------------------------------------

  private linkIsExpired(): boolean {
    return this.now() >= this.linkExpiresAt - this.settings.refreshMarginMs;
  }

  private currentTrack(): Track | undefined {
    const { index, queue } = this.core;
    return index === undefined ? undefined : queue[index];
  }

  /** The audio's own length once it knows it, else what the catalog said. */
  private knownDuration(): number {
    const own = this.audio.duration;
    if (Number.isFinite(own) && own > 0) {
      return own;
    }
    return (this.currentTrack()?.durationMs ?? 0) / millisecondsPerSecond;
  }

  private applyResume(): void {
    if (this.resumeAtSeconds > 0) {
      this.audio.currentTime = this.resumeAtSeconds;
      this.resumeAtSeconds = 0;
    }
  }

  private update(changes: Partial<Core>): void {
    this.core = { ...this.core, ...changes };
    this.publish();
  }

  private setPosition(positionSeconds: number, durationSeconds: number): void {
    if (
      positionSeconds === this.position.positionSeconds &&
      durationSeconds === this.position.durationSeconds
    ) {
      return;
    }
    this.position = { positionSeconds, durationSeconds };
    for (const listener of this.positionListeners) {
      listener();
    }
  }

  private publish(): void {
    const { queue, index, status, message, volume } = this.core;
    const currentTrack = index === undefined ? undefined : queue[index];
    this.snapshot = {
      queue,
      currentTrack,
      status,
      message,
      volume,
      canPrevious: currentTrack !== undefined,
      canNext: index !== undefined && index + 1 < queue.length,
    };
    for (const listener of this.stateListeners) {
      listener();
    }
  }
}
