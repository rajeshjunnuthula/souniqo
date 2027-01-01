import {
  apiErrorResponseSchema,
  streamLinkResponseSchema,
  trackPageResponseSchema,
  userResponseSchema,
  type LoginRequest,
  type MusicMood,
  type PublicUser,
  type RegisterRequest,
  type SearchTracksQuery,
  type StreamLink,
  type TrackPage,
  type TrendingTracksQuery,
} from '@souniqo/contracts';
import { aiSearchApi, type AiSearchApi } from './aiSearchApi';
import { ApiError, isAbortError } from './apiError';
import type {
  CallOptions,
  HttpMethod,
  Parser,
  Transport,
} from './apiTransport';
import { libraryApi, type LibraryApi } from './libraryApi';
import { playbackApi, type PlaybackApi } from './playbackApi';
import {
  recommendationsApi,
  type RecommendationsApi,
} from './recommendationsApi';
import { apiBasePath, apiPaths, streamLinkPath } from './apiPaths';

const refreshRetryDelayMs = 150;
const networkErrorMessage = "Can't reach SOUNIQO right now.";
const unexpectedResponseMessage =
  'SOUNIQO sent an answer this page could not understand.';
const jsonHeaders = {
  Accept: 'application/json',
  'Content-Type': 'application/json',
} as const;

export type { CallOptions } from './apiTransport';

/** The search the API accepts, as the page has it: `limit` is optional (the API has a default). */
export type SearchInput = Pick<SearchTracksQuery, 'q' | 'cursor'> &
  Partial<Pick<SearchTracksQuery, 'limit'>>;
export type TrendingInput = Pick<TrendingTracksQuery, 'genre' | 'cursor'> &
  Partial<Pick<TrendingTracksQuery, 'limit'>>;

export interface ApiClient
  extends LibraryApi, PlaybackApi, RecommendationsApi, AiSearchApi {
  register(input: RegisterRequest): Promise<PublicUser>;
  login(input: LoginRequest): Promise<PublicUser>;
  logout(): Promise<void>;
  currentUser(): Promise<PublicUser>;
  searchTracks(input: SearchInput, options?: CallOptions): Promise<TrackPage>;
  trendingTracks(
    input?: TrendingInput,
    options?: CallOptions,
  ): Promise<TrackPage>;
  /** One row of popular songs with a mood. */
  moodTracks(mood: MusicMood, options?: CallOptions): Promise<TrackPage>;
  /** A fresh play link. Never keep one: ask again when it is needed. */
  streamLink(trackId: string, options?: CallOptions): Promise<StreamLink>;
}

/** `?a=1&b=2` for the values that are set, or an empty string when none are. */
export function queryString(
  params: Readonly<Record<string, string | number | undefined>>,
): string {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined) {
      search.set(name, String(value));
    }
  }
  const text = search.toString();
  return text === '' ? '' : `?${text}`;
}

export interface ApiClientOptions {
  fetchImpl?: typeof fetch;
  basePath?: string;
  /** Pause used between a "retry" answer and the retry. Injectable so tests need not sleep. */
  wait?: (milliseconds: number) => Promise<void>;
}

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
    signal?: AbortSignal,
  ): Promise<Response> {
    try {
      return await fetchImpl(`${basePath}${path}`, {
        method,
        credentials: 'same-origin',
        headers: jsonHeaders,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        ...(signal === undefined ? {} : { signal }),
      });
    } catch (error) {
      if (isAbortError(error)) {
        // Cancelled on purpose: callers ignore it, so it must not look like a network failure.
        throw error;
      }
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

  /** The body of a successful answer, checked against the shared contract. */
  async function parsedBody<Value>(
    response: Response,
    schema: Parser<Value>,
  ): Promise<Value> {
    const parsed = schema.safeParse(await readJson(response));
    if (!parsed.success) {
      throw new ApiError({
        status: response.status,
        code: 'INVALID_RESPONSE',
        message: unexpectedResponseMessage,
      });
    }
    return parsed.data;
  }

  async function userFrom(response: Response): Promise<PublicUser> {
    return (await parsedBody(response, userResponseSchema)).data.user;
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
    {
      body,
      signal,
    }: { body?: object | undefined; signal?: AbortSignal | undefined } = {},
  ): Promise<Response> {
    const first = await exchange(method, path, body, signal);
    if (first.ok) {
      return first;
    }
    const failure = await failureOf(first);
    if (failure.code !== 'ACCESS_TOKEN_EXPIRED') {
      throw failure;
    }
    await renewSessionOnce();
    return expectOk(await exchange(method, path, body, signal));
  }

  const transport: Transport = {
    send: authenticated,
    parse: parsedBody,
    finish: async (response) => {
      // Nothing to read (204), but an unread answer keeps its connection open.
      await readJson(response);
    },
  };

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
    searchTracks: async (input, { signal } = {}) =>
      (
        await parsedBody(
          await authenticated(
            'GET',
            `${apiPaths.searchTracks}${queryString(input)}`,
            { signal },
          ),
          trackPageResponseSchema,
        )
      ).data,
    trendingTracks: async (input = {}, { signal } = {}) =>
      (
        await parsedBody(
          await authenticated(
            'GET',
            `${apiPaths.trendingTracks}${queryString(input)}`,
            { signal },
          ),
          trackPageResponseSchema,
        )
      ).data,
    moodTracks: async (mood, { signal } = {}) =>
      (
        await parsedBody(
          await authenticated(
            'GET',
            `${apiPaths.moodTracks}${queryString({ mood })}`,
            { signal },
          ),
          trackPageResponseSchema,
        )
      ).data,
    streamLink: async (trackId, { signal } = {}) =>
      (
        await parsedBody(
          await authenticated('GET', streamLinkPath(trackId), { signal }),
          streamLinkResponseSchema,
        )
      ).data,
    ...libraryApi(transport),
    ...playbackApi(transport),
    ...recommendationsApi(transport),
    ...aiSearchApi(transport),
  };
}
