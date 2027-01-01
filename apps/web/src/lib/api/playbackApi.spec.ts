import type { PlaybackEventRequest } from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import { createApiClient } from './apiClient';
import { apiPaths } from './apiPaths';
import { errorBody, reply, scriptedNetwork } from './apiTestSupport';

const id = '019b2c00-0000-7000-8000-0000000000aa';
const other = '019b2c00-0000-7000-8000-0000000000bb';
const started: PlaybackEventRequest = {
  type: 'started',
  eventId: id,
  trackId: other,
  occurredAt: '2026-12-24T10:00:00.000Z',
};
const ended: PlaybackEventRequest = {
  type: 'ended',
  eventId: other,
  trackId: id,
  occurredAt: '2026-12-24T10:03:00.000Z',
  outcome: 'completed',
  listenedMs: 180_000,
};
const meta = { requestId: 'req_1' };
const accepted = (duplicate: boolean): Response =>
  reply({ data: { duplicate }, meta }, duplicate ? 200 : 201);
const path = `POST /api${apiPaths.playbackEvents}`;
const refreshUrl = `/api${apiPaths.refresh}`;

function bodyOf(init: RequestInit | undefined): unknown {
  return typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
}

describe('sendPlaybackEvent', () => {
  it('posts the event as it is to the playback events route', async () => {
    const { fetchImpl, requests } = scriptedNetwork({
      [path]: [accepted(false)],
    });
    await createApiClient({ fetchImpl }).sendPlaybackEvent(started);
    expect(requests[0]?.init?.method).toBe('POST');
    expect(bodyOf(requests[0]?.init)).toEqual(started);
  });

  it('sends an ended event with its outcome and listened time', async () => {
    const { fetchImpl, requests } = scriptedNetwork({
      [path]: [accepted(false)],
    });
    await createApiClient({ fetchImpl }).sendPlaybackEvent(ended);
    expect(bodyOf(requests[0]?.init)).toEqual(ended);
  });

  it('says whether the server already had the event', async () => {
    const { fetchImpl } = scriptedNetwork({
      [path]: [accepted(false), accepted(true)],
    });
    const client = createApiClient({ fetchImpl });
    await expect(client.sendPlaybackEvent(started)).resolves.toEqual({
      duplicate: false,
    });
    await expect(client.sendPlaybackEvent(started)).resolves.toEqual({
      duplicate: true,
    });
  });

  it('rejects with the API’s own error (the reporter decides from it what to do)', async () => {
    const { fetchImpl } = scriptedNetwork({
      [path]: [reply(errorBody('VALIDATION_ERROR'), 400)],
    });
    await expect(
      createApiClient({ fetchImpl }).sendPlaybackEvent(started),
    ).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    });
  });

  it('rejects as an unreadable answer when the reply is not what the contract says', async () => {
    const { fetchImpl } = scriptedNetwork({
      [path]: [reply({ data: {}, meta }, 201)],
    });
    await expect(
      createApiClient({ fetchImpl }).sendPlaybackEvent(started),
    ).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('renews an expired session once and sends the same event again', async () => {
    const { fetchImpl, calls, requests } = scriptedNetwork({
      [path]: [reply(errorBody('ACCESS_TOKEN_EXPIRED'), 401), accepted(false)],
      [`POST ${refreshUrl}`]: [
        reply({
          data: { user: { id, email: 'ada@example.com', displayName: 'Ada' } },
          meta,
        }),
      ],
    });
    await createApiClient({ fetchImpl }).sendPlaybackEvent(ended);
    expect(calls).toEqual([path, `POST ${refreshUrl}`, path]);
    expect(bodyOf(requests[2]?.init)).toEqual(ended);
  });

  it('does not renew for someone who is not logged in', async () => {
    const { fetchImpl, calls } = scriptedNetwork({
      [path]: [reply(errorBody('UNAUTHENTICATED'), 401)],
    });
    await expect(
      createApiClient({ fetchImpl }).sendPlaybackEvent(started),
    ).rejects.toMatchObject({
      status: 401,
    });
    expect(calls).toEqual([path]);
  });

  it('reports a lost network as such', async () => {
    const fetchImpl = (): Promise<Response> =>
      Promise.reject(new TypeError('Failed to fetch'));
    await expect(
      createApiClient({ fetchImpl }).sendPlaybackEvent(started),
    ).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    });
  });
});
