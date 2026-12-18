import { describe, expect, it } from 'vitest';
import { getApiStatus } from './apiStatus';

const json = (body: unknown, status = 200) =>
  Promise.resolve(Response.json(body, { status }));

describe('getApiStatus', () => {
  it('reports up when the API is ready', async () => {
    const checks = { postgres: 'up', redis: 'up' };
    const status = await getApiStatus(
      () => json({ status: 'ok', checks }),
      'http://api.test',
    );
    expect(status).toEqual({ state: 'up', checks });
  });

  it('reports degraded when a dependency is down (HTTP 503)', async () => {
    const checks = { postgres: 'up', redis: 'down' };
    const status = await getApiStatus(
      () => json({ status: 'unavailable', checks }, 503),
      'http://api.test',
    );
    expect(status).toEqual({ state: 'degraded', checks });
  });

  it('reports unreachable when the request fails', async () => {
    const status = await getApiStatus(
      () => Promise.reject(new Error('connection refused')),
      'http://api.test',
    );
    expect(status).toEqual({ state: 'unreachable' });
  });

  it('reports unreachable when the body is not the expected shape', async () => {
    const status = await getApiStatus(
      () => json({ hello: 'world' }),
      'http://api.test',
    );
    expect(status).toEqual({ state: 'unreachable' });
  });
});
