import type { Recommendations } from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import { createApiClient } from './apiClient';
import { apiPaths } from './apiPaths';
import { errorBody, reply, scriptedNetwork } from './apiTestSupport';

const path = `GET /api${apiPaths.recommendations}`;
const meta = { requestId: 'req_1' };
const answer: Recommendations = {
  basis: 'taste',
  tracks: [
    {
      id: '019b2c00-0000-7000-8000-0000000000aa',
      title: 'A Song',
      artistName: 'An Artist',
      albumName: null,
      artworkUrl: null,
      durationMs: 200_000,
      genre: 'Jazz',
      reason: { kind: 'genre', genre: 'Jazz' },
    },
  ],
};

describe('recommendations', () => {
  it('gives the songs with their reasons', async () => {
    const { fetchImpl } = scriptedNetwork({
      [path]: [reply({ data: answer, meta })],
    });
    await expect(
      createApiClient({ fetchImpl }).recommendations(),
    ).resolves.toEqual(answer);
  });

  it('can be cancelled', async () => {
    const { fetchImpl, requests } = scriptedNetwork({
      [path]: [reply({ data: answer, meta })],
    });
    const { signal } = new AbortController();
    await createApiClient({ fetchImpl }).recommendations({ signal });
    expect(requests[0]?.init?.signal).toBe(signal);
  });

  it('rejects with the API’s own error', async () => {
    const { fetchImpl } = scriptedNetwork({
      [path]: [reply(errorBody('UPSTREAM_UNAVAILABLE'), 502)],
    });
    await expect(
      createApiClient({ fetchImpl }).recommendations(),
    ).rejects.toMatchObject({ status: 502, code: 'UPSTREAM_UNAVAILABLE' });
  });
});
