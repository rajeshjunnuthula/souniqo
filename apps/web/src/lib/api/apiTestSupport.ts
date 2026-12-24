/** Test helpers shared by the API client specs: a fake network and canned answers. */

export const errorBody = (code: string, message = 'Nope.') => ({
  error: { code, message, requestId: 'req_1' },
});

export const reply = (
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response => Response.json(body, { status, headers });

/** The URL of whatever `fetch` was given (a string, a URL object or a Request). */
function urlOf(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') {
    return input;
  }
  return input instanceof URL ? input.href : input.url;
}

/** A fake network: each "METHOD /path" has a queue of answers; an unplanned call fails the test. */
export function scriptedNetwork(plan: Record<string, Response[]>) {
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

export const noWait = (): Promise<void> => Promise.resolve();
