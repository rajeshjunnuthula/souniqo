import { describe, expect, it } from 'vitest';
import { formatClock, formatClockFromMs } from './formatClock';

describe('formatClock', () => {
  it.each([
    [0, '0:00'],
    [5, '0:05'],
    [59, '0:59'],
    [60, '1:00'],
    [215, '3:35'],
    [599, '9:59'],
    [3599, '59:59'],
    [3600, '1:00:00'],
    [3723, '1:02:03'],
    [86_399, '23:59:59'],
  ])('shows %d seconds as %s', (seconds, text) => {
    expect(formatClock(seconds)).toBe(text);
  });

  it('drops the fraction instead of rounding up', () => {
    expect(formatClock(59.9)).toBe('0:59');
  });

  it.each([-5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'shows %s as 0:00',
    (value) => {
      expect(formatClock(value)).toBe('0:00');
    },
  );
});

describe('formatClockFromMs', () => {
  it('turns milliseconds into the same clock', () => {
    expect(formatClockFromMs(215_000)).toBe('3:35');
    expect(formatClockFromMs(1_690_999)).toBe('28:10');
  });
});
