import { describe, expect, it } from 'vitest';
import { ProviderUnavailableError } from './musicProviderErrors.js';
import { RequestPacer } from './requestPacer.js';

/** With `burst`, sleeping does not move the clock: requests arrive together and wait side by side. */
function pacer(maxRequestsPerSecond = 8, maxWaitMs = 1000, burst = false) {
  const clock = { time: 10_000 };
  const sleeps: number[] = [];
  const instance = new RequestPacer(
    { maxRequestsPerSecond, maxWaitMs },
    () => clock.time,
    (ms) => {
      sleeps.push(ms);
      if (!burst) {
        clock.time += ms;
      }
      return Promise.resolve();
    },
  );
  return { instance, clock, sleeps };
}

describe('RequestPacer', () => {
  it('lets the first request go at once', async () => {
    const { instance, sleeps } = pacer();
    await instance.acquire();
    expect(sleeps).toEqual([]);
  });

  it('spaces requests 125 ms apart at 8 per second', async () => {
    const { instance, sleeps } = pacer();
    for (let i = 0; i < 4; i += 1) {
      await instance.acquire();
    }
    expect(sleeps).toEqual([125, 125, 125]);
  });

  it('never allows more than the limit in any one second', async () => {
    const { instance, clock } = pacer();
    const startedAt: number[] = [];
    for (let i = 0; i < 24; i += 1) {
      await instance.acquire();
      startedAt.push(clock.time);
    }
    for (let i = 8; i < startedAt.length; i += 1) {
      expect(
        (startedAt[i] ?? 0) - (startedAt[i - 8] ?? 0),
      ).toBeGreaterThanOrEqual(1000);
    }
  });

  it('does not make a request wait when it has been quiet', async () => {
    const { instance, clock, sleeps } = pacer();
    await instance.acquire();
    clock.time += 5000;
    await instance.acquire();
    expect(sleeps).toEqual([]);
  });

  it('refuses a request instead of queueing it beyond the longest wait', async () => {
    const { instance } = pacer(8, 1000, true);
    const started: Promise<void>[] = [];
    // Reserve slots without waiting for them to elapse (a burst arriving together).
    for (let i = 0; i < 9; i += 1) {
      started.push(instance.acquire());
    }
    await expect(instance.acquire()).rejects.toBeInstanceOf(
      ProviderUnavailableError,
    );
    await Promise.all(started);
  });

  it('does not reserve a slot for a refused request', async () => {
    const { instance } = pacer(8, 250, true);
    const burst = [instance.acquire(), instance.acquire(), instance.acquire()];
    await expect(instance.acquire()).rejects.toBeInstanceOf(
      ProviderUnavailableError,
    );
    await expect(instance.acquire()).rejects.toBeInstanceOf(
      ProviderUnavailableError,
    );
    await Promise.all(burst);
  });
});
