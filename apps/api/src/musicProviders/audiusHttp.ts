/** Query-string values. Undefined values are left out. */
export type QueryParams = Readonly<Record<string, string | number | undefined>>;

/** `rejected`: Audius answered, and the answer is a definite no (a 4xx such as 400, 403, 404). */
export type JsonOutcome =
  { kind: 'json'; body: unknown } | { kind: 'rejected'; status: number };

export type RedirectOutcome =
  | { kind: 'redirect'; location: string; requestUrl: string }
  | { kind: 'rejected'; status: number };

/**
 * The network side of the Audius provider. Anything that goes wrong on our side of the line
 * (timeouts, 5xx, 429, a broken answer, a tripped breaker) is thrown as ProviderUnavailableError.
 */
export interface AudiusHttp {
  getJson(path: string, params?: QueryParams): Promise<JsonOutcome>;
  /** Asks for a redirect and returns where it points, without following it. */
  getRedirect(path: string, params?: QueryParams): Promise<RedirectOutcome>;
}
