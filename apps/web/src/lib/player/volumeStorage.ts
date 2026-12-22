/** The two calls we need from `localStorage`. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const volumeStorageKey = 'souniqo.volume';
export const defaultVolume = 0.8;

/** The saved volume, or the default when nothing usable is saved (or storage is blocked). */
export function readVolume(storage: StorageLike | undefined): number {
  try {
    const text = storage?.getItem(volumeStorageKey) ?? null;
    // An empty or blank saved value would read as 0 (silent), so it counts as "nothing saved".
    if (text === null || text.trim() === '') {
      return defaultVolume;
    }
    const value = Number(text);
    return Number.isFinite(value) && value >= 0 && value <= 1
      ? value
      : defaultVolume;
  } catch {
    return defaultVolume;
  }
}

/** Remembers the volume. Private windows and blocked storage are fine: it just is not remembered. */
export function saveVolume(
  storage: StorageLike | undefined,
  volume: number,
): void {
  try {
    storage?.setItem(volumeStorageKey, String(volume));
  } catch {
    // Not remembering the volume is not worth bothering the listener about.
  }
}

/** `window.localStorage`, or undefined when the browser will not give it to us. */
export function browserStorage(): StorageLike | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}
