import { describe, expect, it } from 'vitest';
import {
  formatPlayCount,
  formatSongCount,
  formatTimeAgo,
  formatTotalLength,
} from './formatTime';

const now = new Date('2026-12-23T12:00:00.000Z');
const ago = (ms: number): Date => new Date(now.getTime() - ms);
const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

describe('formatTimeAgo', () => {
  it.each([
    [0, 'Just now'],
    [59_999, 'Just now'],
    [minute, '1 minute ago'],
    [12 * minute, '12 minutes ago'],
    [59 * minute + 59_000, '59 minutes ago'],
    [hour, '1 hour ago'],
    [2 * hour, '2 hours ago'],
    [23 * hour + 59 * minute, '23 hours ago'],
    [day, 'Yesterday'],
    [day + 23 * hour, 'Yesterday'],
    [2 * day, '2 days ago'],
    [6 * day + 23 * hour, '6 days ago'],
    [7 * day, 'Last week'],
    [13 * day, 'Last week'],
  ])('shows %d ms ago as "%s"', (elapsed, text) => {
    expect(formatTimeAgo(ago(elapsed), now)).toBe(text);
  });

  it('shows the date for anything older than two weeks', () => {
    expect(formatTimeAgo(ago(14 * day), now)).toBe('9 Dec 2026');
    expect(formatTimeAgo(ago(400 * day), now)).toBe('18 Nov 2025');
  });

  it('shows the date in UTC whatever the time zone of the computer, even late in the evening', () => {
    // 23:30 UTC is already the next day in India; the date shown must not depend on where this runs.
    expect(formatTimeAgo(new Date('2026-11-30T23:30:00.000Z'), now)).toBe(
      '30 Nov 2026',
    );
    expect(formatTimeAgo(new Date('2026-11-01T00:10:00.000Z'), now)).toBe(
      '1 Nov 2026',
    );
  });

  it('treats a time in the future as just now', () => {
    expect(formatTimeAgo(new Date(now.getTime() + 5 * minute), now)).toBe(
      'Just now',
    );
  });
});

describe('formatTotalLength', () => {
  it.each([
    [0, '1 min'],
    [20_000, '1 min'],
    [31 * minute, '31 min'],
    [59 * minute + 29_000, '59 min'],
    [60 * minute, '1 hr'],
    [65 * minute, '1 hr 5 min'],
    [2 * hour, '2 hr'],
    [26 * hour + 30 * minute, '26 hr 30 min'],
  ])('shows %d ms as "%s"', (ms, text) => {
    expect(formatTotalLength(ms)).toBe(text);
  });
});

describe('counts', () => {
  it('says song or songs', () => {
    expect(formatSongCount(0)).toBe('0 songs');
    expect(formatSongCount(1)).toBe('1 song');
    expect(formatSongCount(9)).toBe('9 songs');
  });

  it('only mentions plays after the first', () => {
    expect(formatPlayCount(1)).toBeUndefined();
    expect(formatPlayCount(2)).toBe('2 plays');
    expect(formatPlayCount(12)).toBe('12 plays');
  });
});
