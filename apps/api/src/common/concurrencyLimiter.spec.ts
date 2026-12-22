import { describe, expect, it } from 'vitest';
import { ConcurrencyLimiter } from './concurrencyLimiter.js';

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

describe('ConcurrencyLimiter', () => {
  it('never runs more than the limit at once, and finishes every task', async () => {
    const limiter = new ConcurrencyLimiter(2);
    let active = 0;
    let maxActive = 0;
    const task = async (id: number) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await tick();
      active--;
      return id;
    };
    const results = await Promise.all(
      [0, 1, 2, 3, 4, 5, 6, 7].map((id) => limiter.run(() => task(id))),
    );
    expect(results).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(maxActive).toBe(2);
  });

  it('starts waiting tasks first come, first served', async () => {
    const limiter = new ConcurrencyLimiter(1);
    const order: number[] = [];
    await Promise.all(
      [1, 2, 3, 4].map((id) =>
        limiter.run(async () => {
          order.push(id);
          await tick(2);
        }),
      ),
    );
    expect(order).toEqual([1, 2, 3, 4]);
  });

  it('frees the slot when a task fails, so later tasks still run', async () => {
    const limiter = new ConcurrencyLimiter(1);
    await expect(
      limiter.run(() => Promise.reject(new Error('boom'))),
    ).rejects.toThrow('boom');
    await expect(limiter.run(() => Promise.resolve('ok'))).resolves.toBe('ok');
  });

  it('lets everything through at once when the limit is high enough', async () => {
    const limiter = new ConcurrencyLimiter(10);
    let active = 0;
    let maxActive = 0;
    await Promise.all(
      Array.from({ length: 5 }, () =>
        limiter.run(async () => {
          active++;
          maxActive = Math.max(maxActive, active);
          await tick();
          active--;
        }),
      ),
    );
    expect(maxActive).toBe(5);
  });
});
