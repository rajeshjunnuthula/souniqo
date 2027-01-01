import type { AiSearchResult } from '@souniqo/contracts';
import { describe, expect, it } from 'vitest';
import { createApiClient } from './apiClient';
import { apiPaths } from './apiPaths';
import { errorBody, reply, scriptedNetwork } from './apiTestSupport';

const path = `POST /api${apiPaths.aiSearch}`;
const meta = { requestId: 'req_1' };
const answer: AiSearchResult = {
  source: 'ai',
  searches: ['calm piano'],
  mood: null,
  tracks: [],
};

describe('aiSearch', () => {
  it('sends the sentence in the body, and can be cancelled', async () => {
    const { fetchImpl, requests } = scriptedNetwork({
      [path]: [reply({ data: answer, meta })],
    });
    const { signal } = new AbortController();
    await expect(
      createApiClient({ fetchImpl }).aiSearch('calm piano', { signal }),
    ).resolves.toEqual(answer);
    expect(requests[0]?.init?.body).toBe('{"text":"calm piano"}');
    expect(requests[0]?.init?.signal).toBe(signal);
  });

  it('rejects with the API’s own error', async () => {
    const { fetchImpl } = scriptedNetwork({
      [path]: [reply(errorBody('UPSTREAM_UNAVAILABLE'), 502)],
    });
    await expect(
      createApiClient({ fetchImpl }).aiSearch('calm piano'),
    ).rejects.toMatchObject({ status: 502, code: 'UPSTREAM_UNAVAILABLE' });
  });
});
