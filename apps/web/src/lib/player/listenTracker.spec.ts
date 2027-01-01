import { listenedMsSlackMs, type Track } from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import { ListenTracker } from './listenTracker';

const song = (durationMs = 200_000): Track => ({
  id: 't1',
  title: 'Song',
  artistName: 'Artist',
  albumName: null,
  artworkUrl: null,
  durationMs,
  genre: null,
});

function setup() {
  const clock = { now: 1_000_000 };
  const tracker = new ListenTracker(() => clock.now);
  return { clock, tracker };
}

describe('ListenTracker', () => {
  it('counts the time the audio was playing', () => {
    const { clock, tracker } = setup();
    tracker.begin(song());
    clock.now += 30_000;
    expect(tracker.end('completed')).toEqual({
      track: song(),
      outcome: 'completed',
      listenedMs: 30_000,
    });
  });

  it('does not count time while paused, and counts both stretches around it', () => {
    const { clock, tracker } = setup();
    tracker.begin(song());
    clock.now += 10_000;
    tracker.pause();
    clock.now += 600_000;
    tracker.resume();
    clock.now += 5_000;
    expect(tracker.end('skipped')?.listenedMs).toBe(15_000);
  });

  it('ignores a pause when already paused, and a resume when already running', () => {
    const { clock, tracker } = setup();
    tracker.begin(song());
    clock.now += 4_000;
    tracker.pause();
    clock.now += 1_000;
    tracker.pause();
    tracker.resume();
    clock.now += 2_000;
    tracker.resume();
    clock.now += 3_000;
    expect(tracker.end('stopped')?.listenedMs).toBe(9_000);
  });

  it('keeps what was listened when it ends while paused', () => {
    const { clock, tracker } = setup();
    tracker.begin(song());
    clock.now += 7_000;
    tracker.pause();
    clock.now += 99_000;
    expect(tracker.end('stopped')?.listenedMs).toBe(7_000);
  });

  it('says nothing when there is no listen, and nothing the second time', () => {
    const { clock, tracker } = setup();
    expect(tracker.end('stopped')).toBeUndefined();
    tracker.resume();
    tracker.pause();
    expect(tracker.end('stopped')).toBeUndefined();
    tracker.begin(song());
    clock.now += 1_000;
    expect(tracker.end('skipped')).toBeDefined();
    expect(tracker.end('skipped')).toBeUndefined();
  });

  it('does not start counting on a resume that has no listen', () => {
    const { clock, tracker } = setup();
    tracker.resume();
    clock.now += 50_000;
    tracker.begin(song());
    expect(tracker.end('completed')?.listenedMs).toBe(0);
  });

  it('never reports more than the song plus the slack', () => {
    const { clock, tracker } = setup();
    tracker.begin(song(200_000));
    clock.now += 10 * 60_000;
    expect(tracker.end('completed')?.listenedMs).toBe(
      200_000 + listenedMsSlackMs,
    );
  });

  it('reports exactly the song plus the slack, not less', () => {
    const { clock, tracker } = setup();
    tracker.begin(song(200_000));
    clock.now += 200_000 + listenedMsSlackMs;
    expect(tracker.end('completed')?.listenedMs).toBe(
      200_000 + listenedMsSlackMs,
    );
  });

  it('counts a clock that jumped backwards as no time, never a negative one', () => {
    const { clock, tracker } = setup();
    tracker.begin(song());
    clock.now -= 5_000;
    expect(tracker.end('stopped')?.listenedMs).toBe(0);
  });

  it('does not let a clock that jumped backwards take away time already heard', () => {
    const { clock, tracker } = setup();
    tracker.begin(song());
    clock.now += 10_000;
    clock.now -= 20_000;
    tracker.pause();
    clock.now += 100_000;
    tracker.resume();
    clock.now += 5_000;
    expect(tracker.end('stopped')?.listenedMs).toBe(5_000);
  });

  it('rounds to whole milliseconds', () => {
    const { clock, tracker } = setup();
    tracker.begin(song());
    clock.now += 1_234.6;
    expect(tracker.end('skipped')?.listenedMs).toBe(1_235);
  });

  it('forgets an unfinished listen when a new one begins (the caller ends listens first)', () => {
    const { clock, tracker } = setup();
    tracker.begin(song());
    clock.now += 9_000;
    tracker.begin({ ...song(), id: 't2' });
    clock.now += 1_000;
    const end = tracker.end('completed');
    expect(end?.track.id).toBe('t2');
    expect(end?.listenedMs).toBe(1_000);
  });
});
