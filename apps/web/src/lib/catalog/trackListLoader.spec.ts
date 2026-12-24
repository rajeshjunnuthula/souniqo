import type { Track, TrackPage } from '@souniqo/contracts';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/apiError';
import {
  mergeTracks,
  TrackListLoader,
  type TrackListState,
} from './trackListLoader';

const track = (id: string): Track => ({
  id,
  title: `Song ${id}`,
  artistName: 'Someone',
  albumName: null,
  artworkUrl: null,
  durationMs: 200_000,
  genre: null,
});
const page = (ids: string[], nextCursor: string | null = null): TrackPage => ({
  tracks: ids.map(track),
  nextCursor,
});

const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

interface Request {
  cursor: string | undefined;
  signal: AbortSignal;
  resolve: (page: TrackPage) => void;
  reject: (error: unknown) => void;
}

function setup(options: { ignoreAbort?: boolean } = {}) {
  const requests: Request[] = [];
  const loader = new TrackListLoader(
    (cursor, signal) =>
      new Promise<TrackPage>((resolve, reject) => {
        requests.push({ cursor, signal, resolve, reject });
        if (options.ignoreAbort !== true) {
          signal.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }
      }),
  );
  const state = (): TrackListState => loader.getSnapshot();
  const ready = () => {
    const current = state();
    if (current.status !== 'ready') {
      throw new Error(`expected ready, got ${current.status}`);
    }
    return current;
  };
  const answer = async (index: number, result: TrackPage): Promise<void> => {
    requests[index]?.resolve(result);
    await settle();
  };
  const fail = async (index: number, error: unknown): Promise<void> => {
    requests[index]?.reject(error);
    await settle();
  };
  return { loader, requests, state, ready, answer, fail };
}

const apiError = (
  code: ConstructorParameters<typeof ApiError>[0]['code'],
  extra = {},
) => new ApiError({ status: 0, code, message: 'raw', ...extra });

describe('mergeTracks', () => {
  it('adds new tracks after the old ones, in order', () => {
    expect(
      mergeTracks([track('a'), track('b')], [track('c')]).map((t) => t.id),
    ).toEqual(['a', 'b', 'c']);
  });

  it('leaves out tracks that are already there', () => {
    expect(
      mergeTracks([track('a'), track('b')], [track('b'), track('c')]).map(
        (t) => t.id,
      ),
    ).toEqual(['a', 'b', 'c']);
  });

  it('also drops repeats inside the new page', () => {
    expect(mergeTracks([], [track('a'), track('a')])).toHaveLength(1);
  });
});

describe('TrackListLoader: the first page', () => {
  it('is loading until the first page arrives, then ready with the tracks', async () => {
    const t = setup();
    expect(t.state().status).toBe('loading');
    t.loader.start();
    expect(t.state().status).toBe('loading');
    expect(t.requests).toHaveLength(1);
    expect(t.requests[0]?.cursor).toBeUndefined();
    await t.answer(0, page(['a', 'b'], 'next1'));
    expect(t.ready().tracks.map((x) => x.id)).toEqual(['a', 'b']);
    expect(t.ready().nextCursor).toBe('next1');
    expect(t.ready().isLoadingMore).toBe(false);
  });

  it('shows an empty list as ready with nothing in it', async () => {
    const t = setup();
    t.loader.start();
    await t.answer(0, page([]));
    expect(t.ready().tracks).toEqual([]);
    expect(t.ready().nextCursor).toBeNull();
  });

  it('reports a failure in words and can try again', async () => {
    const t = setup();
    t.loader.start();
    await t.fail(0, apiError('UPSTREAM_UNAVAILABLE'));
    expect(t.state()).toEqual({
      status: 'error',
      message: "The music service isn't responding. Try again.",
    });
    t.loader.retry();
    expect(t.state().status).toBe('loading');
    expect(t.requests).toHaveLength(2);
    await t.answer(1, page(['a']));
    expect(t.ready().tracks).toHaveLength(1);
  });

  it('says how long to wait when rate limited', async () => {
    const t = setup();
    t.loader.start();
    await t.fail(0, apiError('RATE_LIMITED', { retryAfterSeconds: 20 }));
    expect(t.state()).toEqual({
      status: 'error',
      message: 'Too many requests. Try again in 20 seconds.',
    });
  });

  it('retry does nothing unless the first page failed', async () => {
    const t = setup();
    t.loader.start();
    t.loader.retry();
    expect(t.requests).toHaveLength(1);
    await t.answer(0, page(['a']));
    t.loader.retry();
    expect(t.requests).toHaveLength(1);
  });
});

describe('TrackListLoader: load more', () => {
  async function withFirstPage(next: string | null = 'c1') {
    const t = setup();
    t.loader.start();
    await t.answer(0, page(['a', 'b'], next));
    return t;
  }

  it('asks for the next page with the cursor and adds it to the list', async () => {
    const t = await withFirstPage();
    t.loader.loadMore();
    expect(t.requests[1]?.cursor).toBe('c1');
    expect(t.ready().isLoadingMore).toBe(true);
    expect(t.ready().tracks).toHaveLength(2);
    await t.answer(1, page(['c', 'd'], null));
    expect(t.ready().tracks.map((x) => x.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(t.ready().nextCursor).toBeNull();
    expect(t.ready().isLoadingMore).toBe(false);
  });

  it('does not add a track that is already listed', async () => {
    const t = await withFirstPage();
    t.loader.loadMore();
    await t.answer(1, page(['b', 'c']));
    expect(t.ready().tracks.map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('does nothing at the end of the list', async () => {
    const t = await withFirstPage(null);
    t.loader.loadMore();
    expect(t.requests).toHaveLength(1);
  });

  it('does nothing while a page is already coming (a double click is one request)', async () => {
    const t = await withFirstPage();
    t.loader.loadMore();
    t.loader.loadMore();
    expect(t.requests).toHaveLength(2);
  });

  it('does nothing while the first page is still loading', () => {
    const t = setup();
    t.loader.start();
    t.loader.loadMore();
    expect(t.requests).toHaveLength(1);
  });

  it('keeps the tracks, shows the reason, and can try again when more fails', async () => {
    const t = await withFirstPage();
    t.loader.loadMore();
    await t.fail(1, apiError('NETWORK_ERROR'));
    expect(t.ready().tracks).toHaveLength(2);
    expect(t.ready().isLoadingMore).toBe(false);
    expect(t.ready().moreMessage).toBe(
      "Can't reach SOUNIQO. Check your connection.",
    );
    expect(t.ready().nextCursor).toBe('c1');
    t.loader.loadMore();
    expect(t.ready().moreMessage).toBeUndefined();
    expect(t.requests[2]?.cursor).toBe('c1');
    await t.answer(2, page(['c']));
    expect(t.ready().tracks).toHaveLength(3);
  });
});

describe('TrackListLoader: editing what is shown', () => {
  it('changes the songs on screen without asking the server', async () => {
    const t = setup();
    t.loader.start();
    await t.answer(0, page(['a', 'b', 'c'], 'next'));
    t.loader.edit((songs) => songs.filter((song) => song.id !== 'b'));
    expect(t.ready().tracks.map((x) => x.id)).toEqual(['a', 'c']);
    expect(t.ready().nextCursor).toBe('next');
    expect(t.requests).toHaveLength(1);
  });

  it('does nothing while the list is still loading or has failed', async () => {
    const t = setup();
    t.loader.start();
    const loading = t.state();
    t.loader.edit(() => [track('x')]);
    expect(t.state()).toBe(loading);
    await t.fail(0, apiError('UPSTREAM_UNAVAILABLE'));
    const failed = t.state();
    t.loader.edit(() => [track('x')]);
    expect(t.state()).toBe(failed);
    expect(t.state()).not.toHaveProperty('tracks');
  });

  it('tells listeners', async () => {
    const t = setup();
    t.loader.start();
    await t.answer(0, page(['a']));
    const listener = vi.fn();
    t.loader.subscribe(listener);
    t.loader.edit((songs) => songs);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('TrackListLoader: cancelling', () => {
  it('dispose cancels the request that is under way', () => {
    const t = setup();
    t.loader.start();
    t.loader.dispose();
    expect(t.requests[0]?.signal.aborted).toBe(true);
  });

  it('a cancelled request is not shown as a failure', async () => {
    const t = setup();
    t.loader.start();
    t.loader.dispose();
    await settle();
    expect(t.state().status).toBe('loading');
  });

  it('a request cancelled by something else is not shown as an error', async () => {
    const t = setup();
    t.loader.start();
    await t.fail(0, new DOMException('Aborted', 'AbortError'));
    expect(t.state().status).toBe('loading');
  });

  it('ignores an answer that arrives after dispose, even from a service that ignores cancelling', async () => {
    const t = setup({ ignoreAbort: true });
    t.loader.start();
    t.loader.dispose();
    await t.answer(0, page(['a']));
    expect(t.state().status).toBe('loading');
  });

  it('ignores a failure that arrives after dispose', async () => {
    const t = setup({ ignoreAbort: true });
    t.loader.start();
    t.loader.dispose();
    await t.fail(0, apiError('UPSTREAM_UNAVAILABLE'));
    expect(t.state().status).toBe('loading');
  });

  it('starting again replaces the first request: the old answer never lands', async () => {
    const t = setup({ ignoreAbort: true });
    t.loader.start();
    t.loader.start();
    await t.answer(0, page(['old']));
    expect(t.state().status).toBe('loading');
    await t.answer(1, page(['new']));
    expect(t.ready().tracks.map((x) => x.id)).toEqual(['new']);
  });

  it('a late "load more" answer does not land on a list that was restarted', async () => {
    const t = setup({ ignoreAbort: true });
    t.loader.start();
    await t.answer(0, page(['a'], 'c1'));
    t.loader.loadMore();
    t.loader.start();
    await t.answer(1, page(['stale']));
    expect(t.state().status).toBe('loading');
  });
});

describe('TrackListLoader: subscribing', () => {
  it('tells listeners about each change until they unsubscribe', async () => {
    const t = setup();
    const listener = vi.fn();
    const unsubscribe = t.loader.subscribe(listener);
    t.loader.start();
    expect(listener).toHaveBeenCalled();
    listener.mockClear();
    unsubscribe();
    await t.answer(0, page(['a']));
    expect(listener).not.toHaveBeenCalled();
  });

  it('hands out the same snapshot until something changes', async () => {
    const t = setup();
    t.loader.start();
    await t.answer(0, page(['a']));
    expect(t.loader.getSnapshot()).toBe(t.loader.getSnapshot());
  });

  it('dispose stops all listeners', async () => {
    const t = setup({ ignoreAbort: true });
    const listener = vi.fn();
    t.loader.subscribe(listener);
    t.loader.start();
    listener.mockClear();
    t.loader.dispose();
    await t.answer(0, page(['a']));
    expect(listener).not.toHaveBeenCalled();
  });
});
