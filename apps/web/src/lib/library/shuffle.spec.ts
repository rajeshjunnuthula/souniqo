import { describe, expect, it } from 'vitest';
import { shuffled } from './shuffle';

const items = [1, 2, 3, 4, 5, 6, 7, 8];

describe('shuffled', () => {
  it('keeps exactly the same items', () => {
    const result = shuffled(items);
    expect(result).toHaveLength(items.length);
    expect([...result].sort((a, b) => a - b)).toEqual(items);
  });

  it('does not change the list it was given', () => {
    const original = [...items];
    shuffled(original);
    expect(original).toEqual(items);
  });

  it('can put the items in a different order', () => {
    // random() = 0 always swaps with the first place, a fixed, known reordering.
    expect(shuffled(items, () => 0)).toEqual([2, 3, 4, 5, 6, 7, 8, 1]);
  });

  it('can leave the order as it was (random() just below 1 picks the item itself)', () => {
    expect(shuffled(items, () => 0.999999)).toEqual(items);
  });

  it('handles empty and one-item lists', () => {
    expect(shuffled([])).toEqual([]);
    expect(shuffled([1])).toEqual([1]);
  });

  it('reaches every order in a long run (no item is stuck in place)', () => {
    const seen = new Set<number>();
    for (let n = 0; n < 200; n++) {
      seen.add(shuffled(items)[0] ?? 0);
    }
    expect(seen.size).toBe(items.length);
  });
});
