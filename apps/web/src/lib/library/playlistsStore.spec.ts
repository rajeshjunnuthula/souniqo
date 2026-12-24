import type { PlaylistSummary } from '@souniqo/contracts';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/apiError';
import { PlaylistsStore, type PlaylistsState } from './playlistsStore';

const playlist = (
  n: number,
  changes: Partial<PlaylistSummary> = {},
): PlaylistSummary => ({
  id: `019b2c00-0000-7000-8000-${String(n).padStart(12, '0')}`,
  name: `Playlist ${n}`,
  trackCount: 0,
  durationMs: 0,
  coverUrls: [],
  updatedAt: new Date(Date.UTC(2026, 11, 23, 10, n)).toISOString(),
  ...changes,
});
const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

function setup(initial: PlaylistSummary[] = []) {
  const calls: string[] = [];
  const api = {
    playlists: vi.fn(() => {
      calls.push('playlists');
      return Promise.resolve(initial);
    }),
    createPlaylist: vi.fn((name: string) => {
      calls.push(`create ${name}`);
      return Promise.resolve(playlist(9, { name }));
    }),
    renamePlaylist: vi.fn((id: string, name: string) => {
      calls.push(`rename ${name}`);
      return Promise.resolve({
        ...(initial.find((p) => p.id === id) ?? playlist(1)),
        name,
        updatedAt: '2026-12-23T12:00:00.000Z',
      });
    }),
    deletePlaylist: vi.fn((id: string) => {
      calls.push(`delete ${id}`);
      return Promise.resolve();
    }),
    addToPlaylist: vi.fn((id: string) =>
      Promise.resolve({
        playlist: {
          ...(initial.find((p) => p.id === id) ?? playlist(1)),
          trackCount: 5,
          updatedAt: '2026-12-23T12:30:00.000Z',
        },
        added: true,
      }),
    ),
  };
  return { store: new PlaylistsStore(api), api, calls };
}
const ready = (state: PlaylistsState): readonly PlaylistSummary[] => {
  if (state.status !== 'ready') {
    throw new Error(`expected ready, got ${state.status}`);
  }
  return state.playlists;
};

describe('loading', () => {
  it('starts idle, shows loading, then the playlists newest first', async () => {
    const { store } = setup([playlist(1), playlist(3), playlist(2)]);
    expect(store.getSnapshot().status).toBe('idle');
    store.load();
    expect(store.getSnapshot().status).toBe('loading');
    await settle();
    expect(ready(store.getSnapshot()).map((p) => p.name)).toEqual([
      'Playlist 3',
      'Playlist 2',
      'Playlist 1',
    ]);
  });

  it('loads only once (a second call while loading or loaded does nothing)', async () => {
    const { store, api } = setup([playlist(1)]);
    store.load();
    store.load();
    await settle();
    store.load();
    await settle();
    expect(api.playlists).toHaveBeenCalledTimes(1);
  });

  it('shows why it failed, and the next load tries again', async () => {
    const { store, api } = setup();
    api.playlists.mockRejectedValueOnce(
      new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'x' }),
    );
    store.load();
    await settle();
    expect(store.getSnapshot()).toEqual({
      status: 'error',
      message: "Can't reach SOUNIQO. Check your connection.",
    });
    store.load();
    await settle();
    expect(store.getSnapshot().status).toBe('ready');
  });

  it('reload keeps the list on screen while it refreshes, and keeps it if the refresh fails', async () => {
    const { store, api } = setup([playlist(1)]);
    store.load();
    await settle();
    api.playlists.mockRejectedValueOnce(
      new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'x' }),
    );
    store.reload();
    expect(store.getSnapshot().status).toBe('ready');
    await settle();
    expect(store.getSnapshot().status).toBe('ready');
    expect(ready(store.getSnapshot())).toHaveLength(1);
  });

  it('reload asks again even when loaded', async () => {
    const { store, api } = setup([playlist(1)]);
    store.load();
    await settle();
    store.reload();
    await settle();
    expect(api.playlists).toHaveBeenCalledTimes(2);
  });
});

describe('creating, renaming, deleting', () => {
  it('a new playlist goes to the top and is returned', async () => {
    const { store } = setup([playlist(1)]);
    store.load();
    await settle();
    const result = await store.create('Road trip');
    expect(result).toMatchObject({
      kind: 'created',
      playlist: { name: 'Road trip' },
    });
    expect(ready(store.getSnapshot())[0]?.name).toBe('Road trip');
    expect(ready(store.getSnapshot())).toHaveLength(2);
  });

  it('a failed create says why and changes nothing', async () => {
    const { store, api } = setup([playlist(1)]);
    store.load();
    await settle();
    api.createPlaylist.mockRejectedValueOnce(
      new ApiError({
        status: 409,
        code: 'LIMIT_REACHED',
        message: 'You can have up to 100 playlists.',
      }),
    );
    const result = await store.create('One more');
    expect(result).toEqual({
      kind: 'failed',
      message: 'You can have up to 100 playlists.',
    });
    expect(ready(store.getSnapshot())).toHaveLength(1);
  });

  it('a renamed playlist replaces its old copy and moves to the top', async () => {
    const first = playlist(1);
    const { store } = setup([playlist(2), first]);
    store.load();
    await settle();
    const result = await store.rename(first.id, 'Better name');
    expect(result.kind).toBe('renamed');
    expect(ready(store.getSnapshot()).map((p) => p.name)).toEqual([
      'Better name',
      'Playlist 2',
    ]);
  });

  it('a deleted playlist disappears from the list', async () => {
    const first = playlist(1);
    const { store, calls } = setup([first, playlist(2)]);
    store.load();
    await settle();
    expect(await store.remove(first.id)).toEqual({ kind: 'deleted' });
    expect(ready(store.getSnapshot()).map((p) => p.name)).toEqual([
      'Playlist 2',
    ]);
    expect(calls).toContain(`delete ${first.id}`);
  });

  it('a failed delete keeps the playlist and says why', async () => {
    const first = playlist(1);
    const { store, api } = setup([first]);
    store.load();
    await settle();
    api.deletePlaylist.mockRejectedValueOnce(
      new ApiError({
        status: 404,
        code: 'NOT_FOUND',
        message: 'Playlist not found.',
      }),
    );
    expect(await store.remove(first.id)).toEqual({
      kind: 'failed',
      message: 'Playlist not found.',
    });
    expect(ready(store.getSnapshot())).toHaveLength(1);
  });
});

describe('adding a song', () => {
  it('says added, and shows the playlist’s new count', async () => {
    const first = playlist(1);
    const { store } = setup([first]);
    store.load();
    await settle();
    const result = await store.addTrack(first.id, 'song');
    expect(result.kind).toBe('added');
    expect(ready(store.getSnapshot())[0]?.trackCount).toBe(5);
  });

  it('says it was already there when the server says so', async () => {
    const first = playlist(1);
    const { store, api } = setup([first]);
    store.load();
    await settle();
    api.addToPlaylist.mockResolvedValueOnce({ playlist: first, added: false });
    expect((await store.addTrack(first.id, 'song')).kind).toBe('alreadyThere');
  });

  it('says why when it fails, for example a full playlist', async () => {
    const first = playlist(1);
    const { store, api } = setup([first]);
    store.load();
    await settle();
    api.addToPlaylist.mockRejectedValueOnce(
      new ApiError({
        status: 409,
        code: 'LIMIT_REACHED',
        message: 'A playlist can hold up to 1,000 songs.',
      }),
    );
    expect(await store.addTrack(first.id, 'song')).toEqual({
      kind: 'failed',
      message: 'A playlist can hold up to 1,000 songs.',
    });
  });
});

describe('updates from other pages, listening, and forgetting', () => {
  it('update puts a newer copy of a playlist in the list', async () => {
    const first = playlist(1);
    const { store } = setup([first, playlist(2)]);
    store.load();
    await settle();
    store.update({
      ...first,
      trackCount: 7,
      updatedAt: '2026-12-23T23:00:00.000Z',
    });
    expect(ready(store.getSnapshot())[0]).toMatchObject({
      id: first.id,
      trackCount: 7,
    });
  });

  it('changes made before the list has loaded do not break it', async () => {
    const { store } = setup();
    store.update(playlist(1));
    expect(store.getSnapshot().status).toBe('idle');
  });

  it('tells listeners about changes until they unsubscribe', async () => {
    const { store } = setup([playlist(1)]);
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    store.load();
    await settle();
    expect(listener).toHaveBeenCalled();
    listener.mockClear();
    unsubscribe();
    store.reload();
    await settle();
    expect(listener).not.toHaveBeenCalled();
  });

  it('forgets everything on reset, and an answer that arrives afterwards does not bring it back', async () => {
    const { store, api } = setup([playlist(1)]);
    let release: (value: PlaylistSummary[]) => void = () => undefined;
    api.playlists.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    store.load();
    store.reset();
    release([playlist(1)]);
    await settle();
    expect(store.getSnapshot().status).toBe('idle');
  });
});
