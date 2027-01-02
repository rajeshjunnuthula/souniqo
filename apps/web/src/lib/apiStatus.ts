import { healthReadySchema, type HealthReady } from '@souniqo/contracts';

export type ApiStatus =
  | { state: 'up'; checks: HealthReady['checks'] }
  | { state: 'degraded'; checks: HealthReady['checks'] }
  | { state: 'unreachable' };

const defaultApiUrl = 'http://127.0.0.1:4000';
const timeoutMs = 2000;

/**
 * Asks the API whether it is ready. Never throws: a missing or broken API
 * is reported as `unreachable` so the page still renders.
 */
export async function getApiStatus(
  fetchImpl: typeof fetch = fetch,
  baseUrl: string = process.env['API_URL'] ?? defaultApiUrl,
): Promise<ApiStatus> {
  try {
    const response = await fetchImpl(new URL('/health/ready', baseUrl), {
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    // The API answers 503 with the same body shape when a dependency is down.
    const parsed = healthReadySchema.safeParse(await response.json());
    if (!parsed.success) {
      return { state: 'unreachable' };
    }
    return {
      state: parsed.data.status === 'ok' ? 'up' : 'degraded',
      checks: parsed.data.checks,
    };
  } catch {
    return { state: 'unreachable' };
  }
}
