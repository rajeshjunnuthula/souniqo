import {
  apiErrorResponseSchema,
  userResponseSchema,
  type LoginRequest,
  type PublicUser,
  type RegisterRequest,
} from '@souniqo/contracts';
import { ApiError } from './apiError';
import { apiBasePath, apiPaths } from './apiPaths';

const refreshRetryDelayMs = 150;
const networkErrorMessage = "Can't reach SOUNIQO right now.";
const unexpectedResponseMessage =
  'SOUNIQO sent an answer this page could not understand.';
const jsonHeaders = {
  Accept: 'application/json',
  'Content-Type': 'application/json',
} as const;

export interface ApiClient {
  register(input: RegisterRequest): Promise<PublicUser>;
  login(input: LoginRequest): Promise<PublicUser>;
  logout(): Promise<void>;
  currentUser(): Promise<PublicUser>;
}

export interface ApiClientOptions {
  fetchImpl?: typeof fetch;
  basePath?: string;
  /** Pause used between a "retry" answer and the retry. Injectable so tests need not sleep. */
  wait?: (milliseconds: number) => Promise<void>;
}

type HttpMethod = 'GET' | 'POST';

function defaultWait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

/** Whole seconds from a Retry-After header, or undefined when absent or not a plain number. */
export function parseRetryAfter(value: string | null): number | undefined {
  if (value === null || !/^\d+$/.test(value)) {
    return undefined;
  }
  return Number.parseInt(value, 10);
}

/**
 * The one place the browser talks to the API: sends JSON with the session cookies,
 * turns every failure into an `ApiError`, validates answers against the shared contracts,
 * and renews an expired session once (shared by all requests that need it) before retrying.
 */
export function createApiClient(options: ApiClientOptions = {}): ApiClient {
  const {
    fetchImpl = fetch,
    basePath = apiBasePath,
    wait = defaultWait,
  } = options;

  async function exchange(
    method: HttpMethod,
    path: string,
    body?: object,
  ): Promise<Response> {
    try {
      return await fetchImpl(`${basePath}${path}`, {
        method,
        credentials: 'same-origin',
        headers: jsonHeaders,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw new ApiError({
        status: 0,
        code: 'NETWORK_ERROR',
        message: networkErrorMessage,
      });
    }
  }

  async function readJson(response: Response): Promise<unknown> {
    return response.json().catch(() => undefined);
  }

  async function failureOf(response: Response): Promise<ApiError> {
    const retryAfterSeconds = parseRetryAfter(
      response.headers.get('Retry-After'),
    );
    const parsed = apiErrorResponseSchema.safeParse(await readJson(response));
    if (!parsed.success) {
      // For example an HTML error page from a proxy in front of the API.
      return new ApiError({
        status: response.status,
        code: 'INVALID_RESPONSE',
        message: unexpectedResponseMessage,
        retryAfterSeconds,
      });
    }
    const { code, message, details } = parsed.data.error;
    return new ApiError({
      status: response.status,
      code,
      message,
      details,
      retryAfterSeconds,
    });
  }

  async function expectOk(response: Response): Promise<Response> {
    if (response.ok) {
      return response;
    }
    throw await failureOf(response);
  }

  async function userFrom(response: Response): Promise<PublicUser> {
    const parsed = userResponseSchema.safeParse(await readJson(response));
    if (!parsed.success) {
      throw new ApiError({
        status: response.status,
        code: 'INVALID_RESPONSE',
        message: unexpectedResponseMessage,
      });
    }
    return parsed.data.data.user;
  }

  /** Renews the session cookies. */
  async function renewSession(): Promise<void> {
    const response = await exchange('POST', apiPaths.refresh);
    if (response.ok) {
      // Read and discard the body: an unread response keeps its connection open.
      await readJson(response);
      return;
    }
    const failure = await failureOf(response);
    if (failure.code === 'REFRESH_RETRY') {
      // Another tab refreshed in the same instant, so the browser already holds the new cookies.
      await wait(refreshRetryDelayMs);
      return;
    }
    throw failure;
  }

  // Every request that needs renewing at the same time shares one renewal.
  let renewal: Promise<void> | undefined;
  function renewSessionOnce(): Promise<void> {
    renewal ??= renewSession().finally(() => {
      renewal = undefined;
    });
    return renewal;
  }

  /** A call that needs a login. If the short-lived access token expired, renew it and retry once. */
  async function authenticated(
    method: HttpMethod,
    path: string,
  ): Promise<Response> {
    const first = await exchange(method, path);
    if (first.ok) {
      return first;
    }
    const failure = await failureOf(first);
    if (failure.code !== 'ACCESS_TOKEN_EXPIRED') {
      throw failure;
    }
    await renewSessionOnce();
    return expectOk(await exchange(method, path));
  }

  return {
    register: async (input) =>
      userFrom(
        await expectOk(await exchange('POST', apiPaths.register, input)),
      ),
    login: async (input) =>
      userFrom(await expectOk(await exchange('POST', apiPaths.login, input))),
    logout: async () => {
      await expectOk(await exchange('POST', apiPaths.logout));
    },
    currentUser: async () => userFrom(await authenticated('GET', apiPaths.me)),
  };
}
