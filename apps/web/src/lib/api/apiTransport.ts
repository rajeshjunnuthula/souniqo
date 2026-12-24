export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** What can be changed per call. `signal` cancels the request (the call then rejects with an abort error). */
export interface CallOptions {
  signal?: AbortSignal | undefined;
}

/** Anything with a `safeParse`, which every Zod schema has. Lets the client avoid importing Zod. */
export interface Parser<Value> {
  safeParse(
    input: unknown,
  ): { success: true; data: Value } | { success: false };
}

export interface SendOptions extends CallOptions {
  body?: object | undefined;
}

/**
 * How a group of API calls talks to the server: a call that needs a login (renewing an expired
 * session once, turning every failure into an `ApiError`), and the checks on what comes back.
 */
export interface Transport {
  /** Sends the request and returns the answer. Throws an `ApiError` unless the answer is a success. */
  send: (
    method: HttpMethod,
    path: string,
    options?: SendOptions,
  ) => Promise<Response>;
  /** The body of a successful answer, checked against the shared contract. */
  parse: <Value>(response: Response, schema: Parser<Value>) => Promise<Value>;
  /** For answers with nothing in them (204): lets go of the connection. */
  finish: (response: Response) => Promise<void>;
}
