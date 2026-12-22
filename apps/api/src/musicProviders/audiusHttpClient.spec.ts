import { describe, expect, it } from 'vitest';
import {
  AudiusHttpClient,
  defaultAudiusClientSettings,
  type AudiusClientSettings,
  type FetchLike,
} from './audiusHttpClient.js';
import { CircuitBreaker } from './circuitBreaker.js';
import { ProviderUnavailableError } from './musicProviderErrors.js';
import { RequestPacer } from './requestPacer.js';

interface Call {
  url: string;
  init: RequestInit;
}

type Step = Response | Error | ((call: Call) => Response | Promise<Response>);

const baseUrl = 'https://api.audius.co';

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

/** An error answer that has a body, so tests can check the body was released. */
function errorResponse(
  status: number,
  headers: Record<string, string> = {},
): Response {
  return new Response('{"error":"x"}', { status, headers });
}

function redirectResponse(location?: string): Response {
  return new Response(null, {
    status: 302,
    headers: location === undefined ? {} : { location },
  });
}

function harness(
  steps: Step[],
  overrides: Partial<AudiusClientSettings> = {},
  options: {
    maxRequestsPerSecond?: number;
    pacerMaxWaitMs?: number;
    random?: number;
  } = {},
) {
  const clock = { time: 1_000_000 };
  const sleeps: number[] = [];
  const calls: Call[] = [];
  const queue = [...steps];
  const now = (): number => clock.time;
  const sleep = (ms: number): Promise<void> => {
    sleeps.push(ms);
    clock.time += ms;
    return Promise.resolve();
  };
  const fetchImpl: FetchLike = async (url, init) => {
    const call = { url, init };
    calls.push(call);
    const step = queue.shift();
    if (step === undefined) {
      throw new Error('the test script ran out of answers');
    }
    if (step instanceof Error) {
      throw step;
    }
    return typeof step === 'function' ? step(call) : step;
  };
  const settings: AudiusClientSettings = {
    baseUrl,
    ...defaultAudiusClientSettings,
    ...overrides,
  };
  const client = new AudiusHttpClient(
    settings,
    { fetchImpl, now, sleep, random: () => options.random ?? 0 },
    new CircuitBreaker({ failureThreshold: 5, openMs: 30_000 }, now),
    new RequestPacer(
      {
        maxRequestsPerSecond: options.maxRequestsPerSecond ?? 1000,
        maxWaitMs: options.pacerMaxWaitMs ?? 1000,
      },
      now,
      sleep,
    ),
  );
  return { client, calls, clock, sleeps, queue };
}

async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected a failure');
}

describe('requests', () => {
  it('sends one plain GET with the app name and the given parameters', async () => {
    const { client, calls } = harness([jsonResponse({ data: [] })]);
    await client.getJson('/v1/tracks/search', {
      query: 'lo fi',
      limit: 20,
      offset: 0,
      genre: undefined,
    });
    expect(calls).toHaveLength(1);
    const url = new URL(calls[0]?.url ?? '');
    expect(url.origin + url.pathname).toBe(
      'https://api.audius.co/v1/tracks/search',
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      query: 'lo fi',
      limit: '20',
      offset: '0',
      app_name: 'souniqo',
    });
    expect(calls[0]?.init.method).toBe('GET');
    expect(calls[0]?.init.redirect).toBe('manual');
    expect(calls[0]?.init.signal).toBeInstanceOf(AbortSignal);
  });

  it('sends no cookies, no authorisation and no body', async () => {
    const { client, calls } = harness([jsonResponse({ data: [] })]);
    await client.getJson('/v1/tracks/trending');
    const headers = new Headers(calls[0]?.init.headers);
    expect([...headers.keys()]).toEqual(['accept']);
    expect(calls[0]?.init.body).toBeUndefined();
    expect(calls[0]?.init.credentials).toBeUndefined();
  });

  it('encodes search text so it cannot add parameters', async () => {
    const { client, calls } = harness([jsonResponse({ data: [] })]);
    await client.getJson('/v1/tracks/search', { query: 'a&app_name=evil#x' });
    const url = new URL(calls[0]?.url ?? '');
    expect(url.searchParams.get('query')).toBe('a&app_name=evil#x');
    expect(url.searchParams.getAll('app_name')).toEqual(['souniqo']);
  });

  it('returns the parsed JSON body', async () => {
    const { client } = harness([jsonResponse({ data: [1, 2] })]);
    expect(await client.getJson('/x')).toEqual({
      kind: 'json',
      body: { data: [1, 2] },
    });
  });
});

describe('definite answers (4xx)', () => {
  it.each([400, 401, 403, 404, 410, 422])(
    'reports %i as rejected, without retrying',
    async (status) => {
      const answer = errorResponse(status);
      const { client, calls, sleeps } = harness([answer]);
      expect(await client.getJson('/x')).toEqual({ kind: 'rejected', status });
      expect(calls).toHaveLength(1);
      expect(sleeps).toEqual([]);
      expect(answer.bodyUsed).toBe(true);
    },
  );

  it('never counts them against the service: many 404s do not open the circuit', async () => {
    const { client } = harness([
      ...Array.from({ length: 10 }, () => errorResponse(404)),
      jsonResponse({ data: [] }),
    ]);
    for (let i = 0; i < 10; i += 1) {
      await client.getJson('/x');
    }
    expect(await client.getJson('/x')).toMatchObject({ kind: 'json' });
  });
});

describe('retrying', () => {
  it('retries once after a 5xx and returns the second answer', async () => {
    const failed = errorResponse(503);
    const { client, calls, sleeps } = harness([
      failed,
      jsonResponse({ ok: 1 }),
    ]);
    expect(await client.getJson('/x')).toEqual({
      kind: 'json',
      body: { ok: 1 },
    });
    expect(calls).toHaveLength(2);
    expect(sleeps).toEqual([200]);
    expect(failed.bodyUsed).toBe(true);
  });

  it('retries once after a network error', async () => {
    const { client, calls } = harness([
      new TypeError('fetch failed'),
      jsonResponse({ ok: 1 }),
    ]);
    expect(await client.getJson('/x')).toMatchObject({ kind: 'json' });
    expect(calls).toHaveLength(2);
  });

  it('adds jitter to the wait, up to the configured amount', async () => {
    const half = harness(
      [errorResponse(500), jsonResponse({})],
      {},
      { random: 0.5 },
    );
    await half.client.getJson('/x');
    expect(half.sleeps).toEqual([300]);

    const nearlyOne = harness(
      [errorResponse(500), jsonResponse({})],
      {},
      { random: 0.999 },
    );
    await nearlyOne.client.getJson('/x');
    expect(nearlyOne.sleeps).toEqual([399]);
  });

  it('gives up after one retry: two attempts at most, then ProviderUnavailableError', async () => {
    const { client, calls } = harness([
      errorResponse(502),
      errorResponse(502),
      jsonResponse({}),
    ]);
    expect(await failureOf(client.getJson('/x'))).toBeInstanceOf(
      ProviderUnavailableError,
    );
    expect(calls).toHaveLength(2);
  });

  it('does not retry when the retry would run past the total time limit', async () => {
    // A slow first attempt that uses up nearly all of the 6 seconds, then fails.
    const { client, calls, clock, sleeps } = harness([
      () => {
        clock.time += 5900;
        return errorResponse(503);
      },
      jsonResponse({}),
    ]);
    expect(await failureOf(client.getJson('/x'))).toBeInstanceOf(
      ProviderUnavailableError,
    );
    expect(calls).toHaveLength(1);
    // No pointless wait before giving up either.
    expect(sleeps).toEqual([]);
  });

  it('retries when there is time left', async () => {
    const { client, calls, clock } = harness([
      () => {
        clock.time += 3000;
        return errorResponse(503);
      },
      jsonResponse({}),
    ]);
    expect(await client.getJson('/x')).toMatchObject({ kind: 'json' });
    expect(calls).toHaveLength(2);
  });
});

describe('429 (the provider asking us to slow down)', () => {
  it('waits as long as Retry-After says (when short), then retries', async () => {
    const { client, sleeps, calls } = harness([
      errorResponse(429, { 'retry-after': '1' }),
      jsonResponse({}),
    ]);
    expect(await client.getJson('/x')).toMatchObject({ kind: 'json' });
    expect(sleeps).toEqual([1000]);
    expect(calls).toHaveLength(2);
  });

  it.each([
    ['too long', { 'retry-after': '5' }],
    ['missing', {}],
    ['a date', { 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' }],
    ['negative', { 'retry-after': '-1' }],
    ['not a number', { 'retry-after': 'soon' }],
  ])('does not retry when Retry-After is %s', async (_name, headers) => {
    const { client, calls, sleeps } = harness([
      errorResponse(429, headers),
      jsonResponse({}),
    ]);
    expect(await failureOf(client.getJson('/x'))).toBeInstanceOf(
      ProviderUnavailableError,
    );
    expect(calls).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });
});

describe('timeouts', () => {
  it('gives each attempt a time limit through an abort signal', async () => {
    const { client, calls } = harness([jsonResponse({})]);
    await client.getJson('/x');
    const signal = calls[0]?.init.signal;
    expect(signal?.aborted).toBe(false);
  });

  it('gives up on a request that never answers, and tries once more', async () => {
    const hang = (call: Call): Promise<Response> =>
      new Promise((_resolve, reject) => {
        call.init.signal?.addEventListener('abort', () => {
          reject(new Error('aborted'));
        });
      });
    const { client, calls } = harness([hang, hang, jsonResponse({})], {
      attemptTimeoutMs: 15,
    });
    expect(await failureOf(client.getJson('/x'))).toBeInstanceOf(
      ProviderUnavailableError,
    );
    expect(calls).toHaveLength(2);
  });

  it('also covers a body that stops arriving halfway', async () => {
    const stalled = (call: Call): Response => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"da'));
          call.init.signal?.addEventListener('abort', () => {
            controller.error(new Error('aborted'));
          });
        },
      });
      return new Response(stream, { status: 200 });
    };
    const { client } = harness([stalled, stalled], { attemptTimeoutMs: 15 });
    expect(await failureOf(client.getJson('/x'))).toBeInstanceOf(
      ProviderUnavailableError,
    );
  });
});

describe('unusable answers', () => {
  it('rejects text that is not JSON, without retrying', async () => {
    const { client, calls } = harness([
      new Response('<html>oops</html>', { status: 200 }),
      jsonResponse({}),
    ]);
    expect(await failureOf(client.getJson('/x'))).toBeInstanceOf(
      ProviderUnavailableError,
    );
    expect(calls).toHaveLength(1);
  });

  it('rejects an answer larger than the limit when the size is announced', async () => {
    const big = new Response('{}', {
      status: 200,
      headers: { 'content-length': '5000' },
    });
    const { client } = harness([big], { maxBodyBytes: 1000 });
    expect(await failureOf(client.getJson('/x'))).toBeInstanceOf(
      ProviderUnavailableError,
    );
    expect(big.bodyUsed).toBe(true);
  });

  it('rejects an answer larger than the limit even when no size is announced', async () => {
    const chunks = [
      new TextEncoder().encode('{"a":"'),
      new TextEncoder().encode('x'.repeat(2000)),
      new TextEncoder().encode('"}'),
    ];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(chunk);
        }
        controller.close();
      },
    });
    const { client } = harness([new Response(stream, { status: 200 })], {
      maxBodyBytes: 1000,
    });
    expect(await failureOf(client.getJson('/x'))).toBeInstanceOf(
      ProviderUnavailableError,
    );
  });

  it('accepts an answer of exactly the limit', async () => {
    const body = JSON.stringify({ a: 'x'.repeat(20) });
    const { client } = harness([new Response(body, { status: 200 })], {
      maxBodyBytes: new TextEncoder().encode(body).byteLength,
    });
    expect(await client.getJson('/x')).toMatchObject({ kind: 'json' });
  });

  it('refuses a redirect when JSON was expected', async () => {
    const { client } = harness([
      redirectResponse('https://elsewhere.example/x'),
    ]);
    expect(await failureOf(client.getJson('/x'))).toBeInstanceOf(
      ProviderUnavailableError,
    );
  });
});

describe('getRedirect', () => {
  it('returns where the redirect points, and the address that was asked', async () => {
    const { client, calls } = harness([
      redirectResponse('https://creatornode.audius.co/tracks/x?signature=1'),
    ]);
    const outcome = await client.getRedirect('/v1/tracks/abc/stream');
    expect(outcome).toMatchObject({
      kind: 'redirect',
      location: 'https://creatornode.audius.co/tracks/x?signature=1',
    });
    expect(outcome.kind === 'redirect' ? outcome.requestUrl : '').toBe(
      calls[0]?.url,
    );
    expect(calls[0]?.init.redirect).toBe('manual');
  });

  it('reports a 4xx as rejected', async () => {
    const { client } = harness([errorResponse(404)]);
    expect(await client.getRedirect('/x')).toEqual({
      kind: 'rejected',
      status: 404,
    });
  });

  it('retries a 5xx once, like any other request', async () => {
    const { client, calls } = harness([
      errorResponse(503),
      redirectResponse('https://c.audius.co/x'),
    ]);
    expect(await client.getRedirect('/x')).toMatchObject({ kind: 'redirect' });
    expect(calls).toHaveLength(2);
  });

  it('refuses a redirect with no destination', async () => {
    const { client } = harness([redirectResponse()]);
    expect(await failureOf(client.getRedirect('/x'))).toBeInstanceOf(
      ProviderUnavailableError,
    );
  });

  it('refuses a plain 200 answer (there should be a redirect)', async () => {
    const { client } = harness([jsonResponse({})]);
    expect(await failureOf(client.getRedirect('/x'))).toBeInstanceOf(
      ProviderUnavailableError,
    );
  });
});

describe('circuit breaker in use', () => {
  function failures(count: number): Step[] {
    return Array.from({ length: count * 2 }, () => errorResponse(503));
  }

  it('stops calling the service after five failed requests in a row', async () => {
    const { client, calls } = harness([...failures(5), jsonResponse({})]);
    for (let i = 0; i < 5; i += 1) {
      await failureOf(client.getJson('/x'));
    }
    expect(calls).toHaveLength(10);
    expect(await failureOf(client.getJson('/x'))).toBeInstanceOf(
      ProviderUnavailableError,
    );
    expect(calls).toHaveLength(10);
  });

  it('tries again after 30 seconds and goes back to normal when that works', async () => {
    const { client, clock, calls } = harness([
      ...failures(5),
      jsonResponse({ a: 1 }),
      jsonResponse({ a: 2 }),
    ]);
    for (let i = 0; i < 5; i += 1) {
      await failureOf(client.getJson('/x'));
    }
    clock.time += 30_000;
    expect(await client.getJson('/x')).toMatchObject({ kind: 'json' });
    expect(await client.getJson('/x')).toMatchObject({ kind: 'json' });
    expect(calls).toHaveLength(12);
  });

  it('lets only one test request through while the circuit is half open', async () => {
    let release: (response: Response) => void = () => undefined;
    const pending = (): Promise<Response> =>
      new Promise((resolve) => {
        release = resolve;
      });
    const { client, clock, calls } = harness([...failures(5), pending]);
    for (let i = 0; i < 5; i += 1) {
      await failureOf(client.getJson('/x'));
    }
    clock.time += 30_000;
    const probe = client.getJson('/x');
    await Promise.resolve();
    expect(await failureOf(client.getJson('/x'))).toBeInstanceOf(
      ProviderUnavailableError,
    );
    expect(calls).toHaveLength(11);
    release(jsonResponse({}));
    expect(await probe).toMatchObject({ kind: 'json' });
  });

  it('opens for another 30 seconds if the test request fails', async () => {
    const { client, clock, calls } = harness([
      ...failures(5),
      errorResponse(503),
      errorResponse(503),
    ]);
    for (let i = 0; i < 5; i += 1) {
      await failureOf(client.getJson('/x'));
    }
    clock.time += 30_000;
    await failureOf(client.getJson('/x'));
    const callsAfterProbe = calls.length;
    await failureOf(client.getJson('/x'));
    expect(calls).toHaveLength(callsAfterProbe);
  });

  it('counts a request, not an attempt: one request with its retry is one failure', async () => {
    const { client, calls } = harness([
      ...failures(4),
      errorResponse(503),
      jsonResponse({}),
    ]);
    for (let i = 0; i < 4; i += 1) {
      await failureOf(client.getJson('/x'));
    }
    expect(await client.getJson('/x')).toMatchObject({ kind: 'json' });
    expect(calls).toHaveLength(10);
  });

  it('is not tripped by requests our own pacing refused', async () => {
    const { client, calls, clock } = harness(
      [jsonResponse({}), jsonResponse({})],
      {},
      {
        maxRequestsPerSecond: 8,
        pacerMaxWaitMs: 0,
      },
    );
    await client.getJson('/x');
    for (let i = 0; i < 10; i += 1) {
      await failureOf(client.getJson('/x'));
    }
    clock.time += 1000;
    expect(await client.getJson('/x')).toMatchObject({ kind: 'json' });
    expect(calls).toHaveLength(2);
  });
});

describe('pacing in use', () => {
  it('spaces consecutive requests to stay under the per-second limit', async () => {
    const { client, sleeps } = harness(
      Array.from({ length: 4 }, () => jsonResponse({})),
      {},
      { maxRequestsPerSecond: 8 },
    );
    for (let i = 0; i < 4; i += 1) {
      await client.getJson('/x');
    }
    expect(sleeps).toEqual([125, 125, 125]);
  });

  it('counts a retry as a request of its own', async () => {
    const { client, sleeps } = harness(
      [errorResponse(503), jsonResponse({})],
      {},
      { maxRequestsPerSecond: 8 },
    );
    await client.getJson('/x');
    // 200 ms retry delay already exceeds the 125 ms spacing, so only the delay is slept.
    expect(sleeps).toEqual([200]);
  });
});
