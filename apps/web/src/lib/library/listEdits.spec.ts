import { describe, expect, it } from 'vitest';
import { moveItem, removeItem } from './listEdits';

const list = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }));
const order = (items: readonly { id: string }[]): string =>
  items.map((item) => item.id).join('');

describe('moveItem', () => {
  it.each([
    ['to the top', 'd', 0, 'dabce'],
    ['up one place', 'c', 1, 'acbde'],
    ['down one place', 'b', 2, 'acbde'],
    ['to the very end', 'a', 4, 'bcdea'],
    ['to where it already is', 'c', 2, 'abcde'],
    ['past the end (means the end)', 'a', 99, 'bcdea'],
    ['before the start (means the top)', 'e', -3, 'eabcd'],
  ])('moves a song %s', (_label, id, position, expected) => {
    expect(order(moveItem(list, id, position))).toBe(expected);
  });

  it('leaves the list alone for a song that is not in it', () => {
    expect(order(moveItem(list, 'zzz', 0))).toBe('abcde');
  });

  it('does not change the list it was given, and keeps the same songs', () => {
    const before = order(list);
    const moved = moveItem(list, 'e', 0);
    expect(order(list)).toBe(before);
    expect([...moved].map((item) => item.id).sort()).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
    ]);
  });

  it('works on lists of one and none', () => {
    expect(order(moveItem([{ id: 'a' }], 'a', 5))).toBe('a');
    expect(moveItem([], 'a', 0)).toEqual([]);
  });
});

describe('removeItem', () => {
  it('removes that song only', () => {
    expect(order(removeItem(list, 'c'))).toBe('abde');
  });

  it('leaves the list as it is for a song that is not in it, and does not change the original', () => {
    expect(order(removeItem(list, 'zzz'))).toBe('abcde');
    expect(list).toHaveLength(5);
  });
});
