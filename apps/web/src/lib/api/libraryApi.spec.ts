import { describe, expect, it } from 'vitest';
import { createApiClient } from './apiClient';
import { apiPaths } from './apiPaths';
import { errorBody, reply, scriptedNetwork } from './apiTestSupport';

const id = '019b2c00-0000-7000-8000-0000000000aa';
const other = '019b2c00-0000-7000-8000-0000000000bb';
const song = {
  id,
  title: 'Lofi',
  artistName: 'Someone',
  albumName: null,
  artworkUrl: 'https://cdn.example/a.jpg',
  durationMs: 215_000,
  genre: null,
  isAvailable: true,
};
const summary = {
  id: other,
  name: 'Mix',
  trackCount: 2,
  durationMs: 400_000,
  coverUrls: ['https://cdn.example/a.jpg'],
  updatedAt: '2026-12-23T10:00:00.000Z',
};
const meta = { requestId: 'req_1' };
const wrap = (data: unknown) => ({ data, meta });
const empty = (): Response => new Response(null, { status: 204 });

const api = (path: string) => `/api${path}`;
const playlistUrl = `/api/v1/playlists/${other}`;
const refreshUrl = api(apiPaths.refresh);
const userBody = wrap({
  user: { id, email: 'ada@example.com', displayName: 'Ada' },
});

/** The JSON body a request was sent with. */
function bodyOf(init: RequestInit | undefined): unknown {
  return typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
}

describe('likes', () => {
  it('likes and unlikes with PUT and DELETE, and reads the empty answer', async () => {
    const { fetchImpl, calls } = scriptedNetwork({
      [`PUT /api/v1/me/likes/${id}`]: [empty()],
      [`DELETE /api/v1/me/likes/${id}`]: [empty()],
    });
    const client = createApiClient({ fetchImpl });
    await expect(client.likeTrack(id)).resolves.toBeUndefined();
    await expect(client.unlikeTrack(id)).resolves.toBeUndefined();
    expect(calls).toEqual([
      `PUT /api/v1/me/likes/${id}`,
      `DELETE /api/v1/me/likes/${id}`,
    ]);
  });

  it('reports a song we do not have as a 404', async () => {
    const { fetchImpl } = scriptedNetwork({
      [`PUT /api/v1/me/likes/${id}`]: [reply(errorBody('NOT_FOUND'), 404)],
    });
    await expect(
      createApiClient({ fetchImpl }).likeTrack(id),
    ).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('lists liked songs with a cursor', async () => {
    const { fetchImpl, calls } = scriptedNetwork({
      'GET /api/v1/me/likes?cursor=abc': [
        reply(wrap({ tracks: [song], nextCursor: null })),
      ],
    });
    const page = await createApiClient({ fetchImpl }).likedTracks({
      cursor: 'abc',
    });
    expect(page).toEqual({ tracks: [song], nextCursor: null });
    expect(calls).toEqual(['GET /api/v1/me/likes?cursor=abc']);
  });

  it('asks for the first page without a cursor', async () => {
    const { fetchImpl, calls } = scriptedNetwork({
      'GET /api/v1/me/likes': [reply(wrap({ tracks: [], nextCursor: null }))],
    });
    await createApiClient({ fetchImpl }).likedTracks();
    expect(calls).toEqual(['GET /api/v1/me/likes']);
  });

  it('checks which songs are liked, with the ids in one comma-separated field', async () => {
    const { fetchImpl, requests } = scriptedNetwork({
      [`GET /api/v1/me/likes/status?trackIds=${encodeURIComponent(`${id},${other}`)}`]:
        [reply(wrap({ likedTrackIds: [other] }))],
    });
    await expect(
      createApiClient({ fetchImpl }).likeStatus([id, other]),
    ).resolves.toEqual([other]);
    expect(requests).toHaveLength(1);
  });

  it('refuses an answer that is not a list of ids', async () => {
    const { fetchImpl } = scriptedNetwork({
      [`GET /api/v1/me/likes/status?trackIds=${id}`]: [
        reply(wrap({ likedTrackIds: ['nope'] })),
      ],
    });
    await expect(
      createApiClient({ fetchImpl }).likeStatus([id]),
    ).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });
});

describe('recently played', () => {
  it('records a play with the song id in the body', async () => {
    const { fetchImpl, requests } = scriptedNetwork({
      'POST /api/v1/me/history': [empty()],
    });
    await createApiClient({ fetchImpl }).recordPlay(id);
    expect(bodyOf(requests[0]?.init)).toEqual({ trackId: id });
  });

  it('lists recently played songs with last played and count', async () => {
    const entry = {
      ...song,
      lastPlayedAt: '2026-12-23T09:00:00.000Z',
      playCount: 3,
    };
    const { fetchImpl } = scriptedNetwork({
      'GET /api/v1/me/history': [
        reply(wrap({ tracks: [entry], nextCursor: 'c1' })),
      ],
    });
    await expect(
      createApiClient({ fetchImpl }).recentlyPlayed(),
    ).resolves.toEqual({
      tracks: [entry],
      nextCursor: 'c1',
    });
  });
});

describe('playlists', () => {
  it('lists my playlists', async () => {
    const { fetchImpl } = scriptedNetwork({
      'GET /api/v1/me/playlists': [reply(wrap({ playlists: [summary] }))],
    });
    await expect(createApiClient({ fetchImpl }).playlists()).resolves.toEqual([
      summary,
    ]);
  });

  it('creates a playlist with the name in the body', async () => {
    const { fetchImpl, requests } = scriptedNetwork({
      'POST /api/v1/me/playlists': [reply(wrap({ playlist: summary }), 201)],
    });
    await expect(
      createApiClient({ fetchImpl }).createPlaylist('Mix'),
    ).resolves.toEqual(summary);
    expect(bodyOf(requests[0]?.init)).toEqual({ name: 'Mix' });
  });

  it('reports the playlist limit as 409 LIMIT_REACHED', async () => {
    const { fetchImpl } = scriptedNetwork({
      'POST /api/v1/me/playlists': [
        reply(errorBody('LIMIT_REACHED', 'Too many.'), 409),
      ],
    });
    await expect(
      createApiClient({ fetchImpl }).createPlaylist('Mix'),
    ).rejects.toMatchObject({
      status: 409,
      code: 'LIMIT_REACHED',
    });
  });

  it('reads one playlist with a page of songs', async () => {
    const { fetchImpl } = scriptedNetwork({
      [`GET ${playlistUrl}`]: [
        reply(wrap({ playlist: summary, tracks: [song], nextCursor: null })),
      ],
      [`GET ${playlistUrl}?cursor=c2`]: [
        reply(wrap({ playlist: summary, tracks: [], nextCursor: null })),
      ],
    });
    const client = createApiClient({ fetchImpl });
    expect((await client.playlist(other)).tracks).toEqual([song]);
    await expect(
      client.playlist(other, { cursor: 'c2' }),
    ).resolves.toMatchObject({ tracks: [] });
  });

  it('renames with PATCH and deletes with DELETE', async () => {
    const { fetchImpl, requests, calls } = scriptedNetwork({
      [`PATCH ${playlistUrl}`]: [
        reply(wrap({ playlist: { ...summary, name: 'New' } })),
      ],
      [`DELETE ${playlistUrl}`]: [empty()],
    });
    const client = createApiClient({ fetchImpl });
    await expect(client.renamePlaylist(other, 'New')).resolves.toMatchObject({
      name: 'New',
    });
    await expect(client.deletePlaylist(other)).resolves.toBeUndefined();
    expect(bodyOf(requests[0]?.init)).toEqual({ name: 'New' });
    expect(calls).toEqual([`PATCH ${playlistUrl}`, `DELETE ${playlistUrl}`]);
  });

  it('adds a song: 201 means added, 200 means it was already there', async () => {
    const { fetchImpl, requests } = scriptedNetwork({
      [`POST ${playlistUrl}/tracks`]: [
        reply(wrap({ playlist: summary, added: true }), 201),
        reply(wrap({ playlist: summary, added: false }), 200),
      ],
    });
    const client = createApiClient({ fetchImpl });
    expect((await client.addToPlaylist(other, id)).added).toBe(true);
    expect((await client.addToPlaylist(other, id)).added).toBe(false);
    expect(bodyOf(requests[0]?.init)).toEqual({ trackId: id });
  });

  it('removes a song and moves a song', async () => {
    const { fetchImpl, requests, calls } = scriptedNetwork({
      [`DELETE ${playlistUrl}/tracks/${id}`]: [empty()],
      [`PUT ${playlistUrl}/tracks/${id}/position`]: [
        reply(wrap({ playlist: summary })),
      ],
    });
    const client = createApiClient({ fetchImpl });
    await expect(client.removeFromPlaylist(other, id)).resolves.toBeUndefined();
    await expect(client.moveInPlaylist(other, id, 3)).resolves.toEqual(summary);
    expect(calls).toEqual([
      `DELETE ${playlistUrl}/tracks/${id}`,
      `PUT ${playlistUrl}/tracks/${id}/position`,
    ]);
    expect(bodyOf(requests[1]?.init)).toEqual({ position: 3 });
  });

  it('keeps ids from changing the address', async () => {
    const { fetchImpl, calls } = scriptedNetwork({
      'DELETE /api/v1/playlists/a%2Fb%3Fc': [empty()],
    });
    await createApiClient({ fetchImpl }).deletePlaylist('a/b?c');
    expect(calls).toEqual(['DELETE /api/v1/playlists/a%2Fb%3Fc']);
  });

  it('reports someone else’s playlist as a 404', async () => {
    const { fetchImpl } = scriptedNetwork({
      [`GET ${playlistUrl}`]: [reply(errorBody('NOT_FOUND'), 404)],
    });
    await expect(
      createApiClient({ fetchImpl }).playlist(other),
    ).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('refuses an answer that is not a playlist', async () => {
    const { fetchImpl } = scriptedNetwork({
      'GET /api/v1/me/playlists': [reply(wrap({ playlists: [{ id: 'x' }] }))],
    });
    await expect(
      createApiClient({ fetchImpl }).playlists(),
    ).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });
});

describe('every library call renews an expired session once and sends the same body again', () => {
  it('for a POST with a body', async () => {
    const { fetchImpl, calls, requests } = scriptedNetwork({
      'POST /api/v1/me/history': [
        reply(errorBody('ACCESS_TOKEN_EXPIRED'), 401),
        empty(),
      ],
      [`POST ${refreshUrl}`]: [reply(userBody)],
    });
    await createApiClient({ fetchImpl }).recordPlay(id);
    expect(calls).toEqual([
      'POST /api/v1/me/history',
      `POST ${refreshUrl}`,
      'POST /api/v1/me/history',
    ]);
    expect(bodyOf(requests[0]?.init)).toEqual({ trackId: id });
    expect(bodyOf(requests[2]?.init)).toEqual({ trackId: id });
  });

  it('for a PUT, and does not renew for someone who is not logged in', async () => {
    const renewing = scriptedNetwork({
      [`PUT /api/v1/me/likes/${id}`]: [
        reply(errorBody('ACCESS_TOKEN_EXPIRED'), 401),
        empty(),
      ],
      [`POST ${refreshUrl}`]: [reply(userBody)],
    });
    await createApiClient({ fetchImpl: renewing.fetchImpl }).likeTrack(id);
    expect(renewing.calls).toHaveLength(3);

    const visitor = scriptedNetwork({
      [`PUT /api/v1/me/likes/${id}`]: [
        reply(errorBody('UNAUTHENTICATED'), 401),
      ],
    });
    await expect(
      createApiClient({ fetchImpl: visitor.fetchImpl }).likeTrack(id),
    ).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    expect(visitor.calls).toHaveLength(1);
  });
});

describe('cancelling', () => {
  it('passes the signal on', async () => {
    const controller = new AbortController();
    const { fetchImpl, requests } = scriptedNetwork({
      'GET /api/v1/me/playlists': [reply(wrap({ playlists: [] }))],
    });
    await createApiClient({ fetchImpl }).playlists({
      signal: controller.signal,
    });
    expect(requests[0]?.init?.signal).toBe(controller.signal);
  });
});
