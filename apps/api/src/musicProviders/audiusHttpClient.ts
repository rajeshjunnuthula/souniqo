import type {
  AudiusHttp,
  JsonOutcome,
  QueryParams,
  RedirectOutcome,
} from './audiusHttp.js';
import type { CircuitBreaker } from './circuitBreaker.js';
import { ProviderUnavailableError } from './musicProviderErrors.js';
import type { RequestPacer } from './requestPacer.js';

export interface AudiusClientSettings {
  baseUrl: string;
  /** Sent as `app_name` so Audius can tell which app is calling. */
  appName: string;
  /** Longest one request may take. */
  attemptTimeoutMs: number;
  /** Longest the whole call may take, retry included. */
  totalTimeoutMs: number;
  /** A 429 is retried only if Audius asks us to wait no longer than this. */
  maxRetryAfterMs: number;
  /** A failed attempt waits this long (plus up to the jitter) before the one retry. */
  retryDelayMs: number;
  retryJitterMs: number;
  maxBodyBytes: number;
}

export const defaultAudiusClientSettings: Omit<
  AudiusClientSettings,
  'baseUrl'
> = {
  appName: 'souniqo',
  attemptTimeoutMs: 4000,
  totalTimeoutMs: 6000,
  maxRetryAfterMs: 2000,
  retryDelayMs: 200,
  retryJitterMs: 200,
  maxBodyBytes: 4 * 1024 * 1024,
};

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface AudiusClientDeps {
  fetchImpl: FetchLike;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  /** A number from 0 up to (not including) 1. */
  random: () => number;
}

const maxAttempts = 2;
const millisecondsPerSecond = 1000;

type RequestMode = 'json' | 'redirect';

/** What one attempt turned out to be. */
type Attempt =
  | { kind: 'json'; body: unknown }
  | { kind: 'redirect'; location: string }
  | { kind: 'rejected'; status: number }
  // Worth trying once more. `retryAfterMs` is how long to wait, or undefined if we should not retry.
  | { kind: 'transient'; reason: string; retryAfterMs: number | undefined }
  // The service answered, but with something unusable. Not worth retrying.
  | { kind: 'broken'; reason: string };

function isRedirectStatus(status: number): boolean {
  return status >= 300 && status < 400;
}

/** "Retry-After: 2" means two seconds. (The date form is not used by Audius, so it means "no".) */
function retryAfterMs(response: Response): number | undefined {
  const header = response.headers.get('retry-after');
  return header !== null && /^\d{1,6}$/.test(header)
    ? Number(header) * millisecondsPerSecond
    : undefined;
}

async function discard(response: Response): Promise<void> {
  // An unread body keeps its connection open.
  await response.body?.cancel().catch(() => undefined);
}

/** The body as text, or undefined if it is larger than allowed. */
async function readTextCapped(
  response: Response,
  maxBytes: number,
): Promise<string | undefined> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await discard(response);
    return undefined;
  }
  const reader = response.body?.getReader();
  if (reader === undefined) {
    return '';
  }
  const chunks: Uint8Array[] = [];
  let received = 0;
  let chunk = await reader.read();
  while (!chunk.done) {
    received += chunk.value.byteLength;
    if (received > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return undefined;
    }
    chunks.push(chunk.value);
    chunk = await reader.read();
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export class AudiusHttpClient implements AudiusHttp {
  constructor(
    private readonly settings: AudiusClientSettings,
    private readonly deps: AudiusClientDeps,
    private readonly breaker: CircuitBreaker,
    private readonly pacer: RequestPacer,
  ) {}

  async getJson(path: string, params: QueryParams = {}): Promise<JsonOutcome> {
    const outcome = await this.execute(path, params, 'json');
    if (outcome.kind === 'json' || outcome.kind === 'rejected') {
      return outcome;
    }
    throw new ProviderUnavailableError(
      'Unexpected answer from the music service.',
    );
  }

  async getRedirect(
    path: string,
    params: QueryParams = {},
  ): Promise<RedirectOutcome> {
    const outcome = await this.execute(path, params, 'redirect');
    if (outcome.kind === 'redirect') {
      return { ...outcome, requestUrl: this.urlFor(path, params) };
    }
    if (outcome.kind === 'rejected') {
      return outcome;
    }
    throw new ProviderUnavailableError(
      'Unexpected answer from the music service.',
    );
  }

  private urlFor(path: string, params: QueryParams): string {
    const url = new URL(path, this.settings.baseUrl);
    for (const [name, value] of Object.entries(params)) {
      if (value !== undefined) {
        url.searchParams.set(name, String(value));
      }
    }
    url.searchParams.set('app_name', this.settings.appName);
    return url.href;
  }

  private async execute(
    path: string,
    params: QueryParams,
    mode: RequestMode,
  ): Promise<Attempt> {
    if (!this.breaker.canAttempt()) {
      throw new ProviderUnavailableError(
        'The music service is being given a rest.',
      );
    }
    const url = this.urlFor(path, params);
    const startedAt = this.deps.now();

    for (
      let attemptNumber = 1;
      attemptNumber <= maxAttempts;
      attemptNumber += 1
    ) {
      try {
        await this.pacer.acquire();
      } catch (error) {
        // Refused by our own pacing: if nothing has failed yet, that says nothing about Audius.
        if (attemptNumber === 1) {
          this.breaker.recordNeutral();
        } else {
          this.breaker.recordFailure();
        }
        throw error;
      }

      const remainingMs =
        this.settings.totalTimeoutMs - (this.deps.now() - startedAt);
      const attempt = await this.attemptOnce(
        url,
        mode,
        Math.min(this.settings.attemptTimeoutMs, remainingMs),
      );

      if (attempt.kind === 'transient') {
        const waitMs = attempt.retryAfterMs;
        const elapsedMs = this.deps.now() - startedAt;
        if (
          waitMs !== undefined &&
          attemptNumber < maxAttempts &&
          elapsedMs + waitMs < this.settings.totalTimeoutMs
        ) {
          await this.deps.sleep(waitMs);
          continue;
        }
        this.breaker.recordFailure();
        throw new ProviderUnavailableError(attempt.reason);
      }
      if (attempt.kind === 'broken') {
        this.breaker.recordFailure();
        throw new ProviderUnavailableError(attempt.reason);
      }
      this.breaker.recordSuccess();
      return attempt;
    }
    // Unreachable: the loop always returns or throws on its last pass.
    this.breaker.recordFailure();
    throw new ProviderUnavailableError('The music service did not answer.');
  }

  private async attemptOnce(
    url: string,
    mode: RequestMode,
    timeoutMs: number,
  ): Promise<Attempt> {
    if (timeoutMs <= 0) {
      return {
        kind: 'transient',
        reason: 'The music service took too long.',
        retryAfterMs: undefined,
      };
    }
    const signal = AbortSignal.timeout(timeoutMs);
    let response: Response;
    try {
      response = await this.deps.fetchImpl(url, {
        method: 'GET',
        headers: { accept: 'application/json' },
        redirect: 'manual',
        signal,
      });
    } catch {
      return {
        kind: 'transient',
        reason: signal.aborted
          ? 'The music service took too long.'
          : 'The music service could not be reached.',
        retryAfterMs: this.retryDelay(),
      };
    }

    try {
      return await this.classify(response, mode);
    } catch {
      // The connection dropped or timed out while the answer was still arriving.
      return {
        kind: 'transient',
        reason: signal.aborted
          ? 'The music service took too long.'
          : 'The music service dropped the connection.',
        retryAfterMs: this.retryDelay(),
      };
    }
  }

  private async classify(
    response: Response,
    mode: RequestMode,
  ): Promise<Attempt> {
    const { status } = response;

    if (status === 429) {
      const wait = retryAfterMs(response);
      await discard(response);
      const usable =
        wait !== undefined && wait <= this.settings.maxRetryAfterMs;
      return {
        kind: 'transient',
        reason: 'The music service is limiting our requests.',
        retryAfterMs: usable ? wait : undefined,
      };
    }
    if (status >= 500) {
      await discard(response);
      return {
        kind: 'transient',
        reason: 'The music service had a problem.',
        retryAfterMs: this.retryDelay(),
      };
    }
    if (isRedirectStatus(status)) {
      const location = response.headers.get('location');
      await discard(response);
      if (mode === 'redirect' && location !== null && location !== '') {
        return { kind: 'redirect', location };
      }
      return {
        kind: 'broken',
        reason: 'The music service sent an unexpected redirect.',
      };
    }
    if (status >= 400) {
      await discard(response);
      return { kind: 'rejected', status };
    }
    if (mode === 'redirect') {
      await discard(response);
      return {
        kind: 'broken',
        reason: 'The music service did not send a redirect.',
      };
    }

    const text = await readTextCapped(response, this.settings.maxBodyBytes);
    if (text === undefined) {
      return {
        kind: 'broken',
        reason: 'The music service answer was too large.',
      };
    }
    try {
      const body: unknown = JSON.parse(text);
      return { kind: 'json', body };
    } catch {
      return {
        kind: 'broken',
        reason: 'The music service answer was not valid JSON.',
      };
    }
  }

  private retryDelay(): number {
    return (
      this.settings.retryDelayMs +
      Math.floor(this.deps.random() * this.settings.retryJitterMs)
    );
  }
}
