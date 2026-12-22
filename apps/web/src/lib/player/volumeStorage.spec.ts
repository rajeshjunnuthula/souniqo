import { describe, expect, it } from 'vitest';
import {
  defaultVolume,
  readVolume,
  saveVolume,
  volumeStorageKey,
  type StorageLike,
} from './volumeStorage';

function memoryStorage(initial: Record<string, string> = {}): StorageLike & {
  items: Record<string, string>;
} {
  const items = { ...initial };
  return {
    items,
    getItem: (key) => items[key] ?? null,
    setItem: (key, value) => {
      items[key] = value;
    },
  };
}

const blocked: StorageLike = {
  getItem: () => {
    throw new DOMException('blocked', 'SecurityError');
  },
  setItem: () => {
    throw new DOMException('blocked', 'QuotaExceededError');
  },
};

describe('readVolume', () => {
  it.each([
    ['0.35', 0.35],
    ['0', 0],
    ['1', 1],
  ])('reads %s', (saved, volume) => {
    expect(readVolume(memoryStorage({ [volumeStorageKey]: saved }))).toBe(
      volume,
    );
  });

  it.each(['', '   ', 'loud', '-0.1', '1.5', 'NaN', 'Infinity', '[1]'])(
    'falls back to the default for %j',
    (saved) => {
      expect(readVolume(memoryStorage({ [volumeStorageKey]: saved }))).toBe(
        defaultVolume,
      );
    },
  );

  it('falls back to the default when nothing is saved, storage is blocked or missing', () => {
    expect(readVolume(memoryStorage())).toBe(defaultVolume);
    expect(readVolume(blocked)).toBe(defaultVolume);
    expect(readVolume(undefined)).toBe(defaultVolume);
  });
});

describe('saveVolume', () => {
  it('remembers the volume where readVolume finds it', () => {
    const storage = memoryStorage();
    saveVolume(storage, 0.55);
    expect(readVolume(storage)).toBe(0.55);
  });

  it('does not complain when storage is blocked or missing', () => {
    expect(() => {
      saveVolume(blocked, 0.5);
    }).not.toThrow();
    expect(() => {
      saveVolume(undefined, 0.5);
    }).not.toThrow();
  });
});
