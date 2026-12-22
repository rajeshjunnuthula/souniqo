import { describe, expect, it, vi } from 'vitest';
import { createApiClient, parseRetryAfter } from './apiClient';
import { ApiError } from './apiError';
import { apiPaths } from './apiPaths';

const user = {
  id: '019b2c00-0000-7000-8000-000000000001',
  email: 'ada@example.com',
  displayName: 'Ada',
};
const userBody = { data: { user }, meta: { requestId: 'req_1' } };
const errorBody = (code: string, message = 'Nope.') => ({
  error: { code, message, requestId: 'req_1' },
});

const reply = (
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response => Response.json(body, { status, headers });

const meUrl = `/api${apiPaths.me}`;
const refreshUrl = `/api${apiPaths.refresh}`;

/** The URL of whatever `fetch` was given (a string, a URL object or a Request). */
function urlOf(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') {
    return input;
  }
  return input instanceof URL ? input.href : input.url;
}

/** A fake network: each "METHOD /path" has a queue of answers; an unplanned call fails the test. */
function scriptedNetwork(plan: Record<string, Response[]>) {
  const calls: string[] = [];
  const requests: { url: string; init: RequestInit | undefined }[] = [];
  const fetchImpl: typeof fetch = (input, init) => {
    const key = `${init?.method ?? 'GET'} ${urlOf(input)}`;
    calls.push(key);
    requests.push({ url: urlOf(input), init });
    const next = plan[key]?.shift();
    return next === undefined
      ? Promise.reject(new Error(`unplanned call: ${key}`))
      : Promise.resolve(next);
  };
  return { fetchImpl, calls, requests };
}

const noWait = (): Promise<void> => Promise.resolve();

describe('parseRetryAfter', () => {
  it.each([
    ['60', 60],
    ['0', 0],
    ['1', 1],
  ])('reads %j as %d seconds', (header, seconds) => {
    expect(parseRetryAfter(header)).toBe(seconds);
  });

  it.each([null, '', 'soon', '-5', '1.5', 'Wed, 21 Oct 2026 07:28:00 GMT'])(
    'ignores %j',
    (header) => {
      expect(parseRetryAfter(header)).toBeUndefined();
    },
  );
});

describe('login and register', () => {
  it('sends the details as JSON with the session cookies and returns the user', async () => {
    const { fetchImpl, requests } = scriptedNetwork({
      'POST /api/v1/auth/login': [reply(userBody)],
    });
    const client = createApiClient({ fetchImpl });
    await expect(
      client.login({ email: 'ada@example.com', password: 'secret-secret' }),
    ).resolves.toEqual(user);
    const [request] = requests;
    expect(request?.init?.method).toBe('POST');
    expect(request?.init?.credentials).toBe('same-origin');
    expect(request?.init?.headers).toMatchObject({
      'Content-Type': 'application/json',
    });
    expect(
      JSON.parse(
        typeof request?.init?.body === 'string' ? request.init.body : '',
      ),
    ).toEqual({
      email: 'ada@example.com',
      password: 'secret-secret',
    });
  });

  it('registers and returns the user', async () => {
    const { fetchImpl } = scriptedNetwork({
      'POST /api/v1/auth/register': [reply(userBody, 201)],
    });
    const client = createApiClient({ fetchImpl });
    await expect(
      client.register({
        displayName: 'Ada',
        email: 'ada@example.com',
        password: 'a-long-password',
      }),
    ).resolves.toEqual(user);
  });

  it('turns an error answer into an ApiError and does not try to renew the session', async () => {
    const { fetchImpl, calls } = scriptedNetwork({
      'POST /api/v1/auth/login': [
        reply(
          errorBody('INVALID_CREDENTIALS', 'Email or password is incorrect.'),
          401,
        ),
      ],
    });
    const client = createApiClient({ fetchImpl });
    const failure = client.login({ email: 'a@b.co', password: 'x' });
    await expect(failure).rejects.toBeInstanceOf(ApiError);
    await expect(failure).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_CREDENTIALS',
      message: 'Email or password is incorrect.',
    });
    expect(calls).toEqual(['POST /api/v1/auth/login']);
  });

  it('keeps the field details of a validation error', async () => {
    const details = [
      { field: 'email', message: 'Enter a valid email address.' },
    ];
    const { fetchImpl } = scriptedNetwork({
      'POST /api/v1/auth/register': [
        reply(
          { error: { ...errorBody('VALIDATION_ERROR').error, details } },
          400,
        ),
      ],
    });
    await expect(
      createApiClient({ fetchImpl }).register({
        displayName: 'A',
        email: 'x',
        password: 'y',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', details });
  });

  it('reads the wait time of a rate-limit answer', async () => {
    const { fetchImpl } = scriptedNetwork({
      'POST /api/v1/auth/login': [
        reply(
          errorBody(
            'RATE_LIMITED',
            'Too many attempts. Try again in 60 seconds.',
          ),
          429,
          { 'Retry-After': '60' },
        ),
      ],
    });
    await expect(
      createApiClient({ fetchImpl }).login({ email: 'a@b.co', password: 'x' }),
    ).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      retryAfterSeconds: 60,
    });
  });
});

describe('failures before a proper answer', () => {
  it('reports a network failure as NETWORK_ERROR with status 0', async () => {
    const fetchImpl: typeof fetch = () =>
      Promise.reject(new TypeError('Failed to fetch'));
    await expect(
      createApiClient({ fetchImpl }).currentUser(),
    ).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('reports an HTML error page (for example from a proxy) as INVALID_RESPONSE', async () => {
    const { fetchImpl } = scriptedNetwork({
      'POST /api/v1/auth/login': [
        new Response('<html>Bad gateway</html>', { status: 502 }),
      ],
    });
    await expect(
      createApiClient({ fetchImpl }).login({ email: 'a@b.co', password: 'x' }),
    ).rejects.toMatchObject({
      status: 502,
      code: 'INVALID_RESPONSE',
    });
  });

  it('refuses a success answer that does not match the contract', async () => {
    const { fetchImpl } = scriptedNetwork({
      'POST /api/v1/auth/login': [
        reply({ data: { user: { id: 'not-a-uuid' } } }),
      ],
    });
    await expect(
      createApiClient({ fetchImpl }).login({ email: 'a@b.co', password: 'x' }),
    ).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });
});

describe('currentUser and silent renewal', () => {
  it('returns the user when the session is valid, with one request', async () => {
    const { fetchImpl, calls } = scriptedNetwork({
      [`GET ${meUrl}`]: [reply(userBody)],
    });
    await expect(createApiClient({ fetchImpl }).currentUser()).resolves.toEqual(
      user,
    );
    expect(calls).toEqual([`GET ${meUrl}`]);
  });

  it('renews an expired access token and retries once, without the caller noticing', async () => {
    const { fetchImpl, calls } = scriptedNetwork({
      [`GET ${meUrl}`]: [
        reply(errorBody('ACCESS_TOKEN_EXPIRED'), 401),
        reply(userBody),
      ],
      [`POST ${refreshUrl}`]: [reply(userBody)],
    });
    await expect(createApiClient({ fetchImpl }).currentUser()).resolves.toEqual(
      user,
    );
    expect(calls).toEqual([
      `GET ${meUrl}`,
      `POST ${refreshUrl}`,
      `GET ${meUrl}`,
    ]);
  });

  it('reads the renewal answer to the end, so its connection is released', async () => {
    // Regression: the renewal answer used to be ignored, which left one connection open per renewal.
    const renewalAnswer = reply(userBody);
    const { fetchImpl } = scriptedNetwork({
      [`GET ${meUrl}`]: [
        reply(errorBody('ACCESS_TOKEN_EXPIRED'), 401),
        reply(userBody),
      ],
      [`POST ${refreshUrl}`]: [renewalAnswer],
    });
    await createApiClient({ fetchImpl }).currentUser();
    expect(renewalAnswer.bodyUsed).toBe(true);
  });

  it('does not try to renew when the visitor simply is not logged in', async () => {
    const { fetchImpl, calls } = scriptedNetwork({
      [`GET ${meUrl}`]: [reply(errorBody('UNAUTHENTICATED'), 401)],
    });
    await expect(
      createApiClient({ fetchImpl }).currentUser(),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(calls).toEqual([`GET ${meUrl}`]);
  });

  it('gives up cleanly when the session cannot be renewed (no retry, no loop)', async () => {
    const { fetchImpl, calls } = scriptedNetwork({
      [`GET ${meUrl}`]: [reply(errorBody('ACCESS_TOKEN_EXPIRED'), 401)],
      [`POST ${refreshUrl}`]: [reply(errorBody('SESSION_REVOKED'), 401)],
    });
    await expect(
      createApiClient({ fetchImpl }).currentUser(),
    ).rejects.toMatchObject({ code: 'SESSION_REVOKED' });
    expect(calls).toEqual([`GET ${meUrl}`, `POST ${refreshUrl}`]);
  });

  it('retries only once: if the renewed session is still refused, it reports that', async () => {
    const { fetchImpl, calls } = scriptedNetwork({
      [`GET ${meUrl}`]: [
        reply(errorBody('ACCESS_TOKEN_EXPIRED'), 401),
        reply(errorBody('ACCESS_TOKEN_EXPIRED'), 401),
      ],
      [`POST ${refreshUrl}`]: [reply(userBody)],
    });
    await expect(
      createApiClient({ fetchImpl }).currentUser(),
    ).rejects.toMatchObject({ code: 'ACCESS_TOKEN_EXPIRED' });
    expect(calls).toHaveLength(3);
  });

  it('shares one renewal between requests that expire at the same moment', async () => {
    const { fetchImpl, calls } = scriptedNetwork({
      [`GET ${meUrl}`]: [
        ...Array.from({ length: 3 }, () =>
          reply(errorBody('ACCESS_TOKEN_EXPIRED'), 401),
        ),
        ...Array.from({ length: 3 }, () => reply(userBody)),
      ],
      [`POST ${refreshUrl}`]: [reply(userBody)], // a second renewal would find no answer and fail the test
    });
    const client = createApiClient({ fetchImpl });
    const users = await Promise.all([
      client.currentUser(),
      client.currentUser(),
      client.currentUser(),
    ]);
    expect(users).toEqual([user, user, user]);
    expect(calls.filter((call) => call.startsWith('POST'))).toHaveLength(1);
  });

  it('can renew again later (the shared renewal is cleared once it finishes)', async () => {
    const { fetchImpl, calls } = scriptedNetwork({
      [`GET ${meUrl}`]: [
        reply(errorBody('ACCESS_TOKEN_EXPIRED'), 401),
        reply(userBody),
        reply(errorBody('ACCESS_TOKEN_EXPIRED'), 401),
        reply(userBody),
      ],
      [`POST ${refreshUrl}`]: [reply(userBody), reply(userBody)],
    });
    const client = createApiClient({ fetchImpl });
    await client.currentUser();
    await client.currentUser();
    expect(calls.filter((call) => call.startsWith('POST'))).toHaveLength(2);
  });

  it('waits briefly and retries when another tab renewed at the same moment (409 REFRESH_RETRY)', async () => {
    const wait = vi.fn<(ms: number) => Promise<void>>(noWait);
    const { fetchImpl, calls } = scriptedNetwork({
      [`GET ${meUrl}`]: [
        reply(errorBody('ACCESS_TOKEN_EXPIRED'), 401),
        reply(userBody),
      ],
      [`POST ${refreshUrl}`]: [reply(errorBody('REFRESH_RETRY'), 409)],
    });
    await expect(
      createApiClient({ fetchImpl, wait }).currentUser(),
    ).resolves.toEqual(user);
    expect(wait).toHaveBeenCalledExactlyOnceWith(150);
    expect(calls).toEqual([
      `GET ${meUrl}`,
      `POST ${refreshUrl}`,
      `GET ${meUrl}`,
    ]);
  });
});

describe('logout', () => {
  it('resolves on 204', async () => {
    const { fetchImpl, calls } = scriptedNetwork({
      'POST /api/v1/auth/logout': [new Response(null, { status: 204 })],
    });
    await expect(
      createApiClient({ fetchImpl }).logout(),
    ).resolves.toBeUndefined();
    expect(calls).toEqual(['POST /api/v1/auth/logout']);
  });

  it('reports a failure instead of pretending it worked', async () => {
    const { fetchImpl } = scriptedNetwork({
      'POST /api/v1/auth/logout': [reply(errorBody('FORBIDDEN_ORIGIN'), 403)],
    });
    await expect(createApiClient({ fetchImpl }).logout()).rejects.toMatchObject(
      { code: 'FORBIDDEN_ORIGIN' },
    );
  });
});

describe('options', () => {
  it('uses the configured base path', async () => {
    const { fetchImpl, calls } = scriptedNetwork({
      [`GET /internal${apiPaths.me}`]: [reply(userBody)],
    });
    await createApiClient({ fetchImpl, basePath: '/internal' }).currentUser();
    expect(calls).toEqual([`GET /internal${apiPaths.me}`]);
  });
});
