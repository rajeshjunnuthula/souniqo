import { describe, expect, it } from 'vitest';
import { SingleFlight } from './singleFlight.js';

function deferred<Value>() {
  let resolve: (value: Value) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<Value>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('SingleFlight', () => {
  it('runs the work once for callers that arrive while it is running', async () => {
    const flights = new SingleFlight<number>();
    const gate = deferred<number>();
    let runs = 0;
    const work = (): Promise<number> => {
      runs += 1;
      return gate.promise;
    };
    const all = [
      flights.run('k', work),
      flights.run('k', work),
      flights.run('k', work),
    ];
    gate.resolve(7);
    expect(await Promise.all(all)).toEqual([7, 7, 7]);
    expect(runs).toBe(1);
  });

  it('runs different keys separately', async () => {
    const flights = new SingleFlight<string>();
    const [a, b] = await Promise.all([
      flights.run('a', () => Promise.resolve('A')),
      flights.run('b', () => Promise.resolve('B')),
    ]);
    expect([a, b]).toEqual(['A', 'B']);
  });

  it('starts fresh work once the previous run has finished', async () => {
    const flights = new SingleFlight<number>();
    let runs = 0;
    const work = (): Promise<number> => Promise.resolve((runs += 1));
    expect(await flights.run('k', work)).toBe(1);
    expect(await flights.run('k', work)).toBe(2);
  });

  it('shares a failure with everyone waiting, then allows a new attempt', async () => {
    const flights = new SingleFlight<number>();
    const gate = deferred<number>();
    const first = flights.run('k', () => gate.promise);
    const second = flights.run('k', () => Promise.resolve(99));
    gate.reject(new Error('boom'));
    await expect(first).rejects.toThrow('boom');
    await expect(second).rejects.toThrow('boom');
    expect(await flights.run('k', () => Promise.resolve(5))).toBe(5);
  });

  it('turns work that throws at once into a failure rather than escaping', async () => {
    const flights = new SingleFlight<number>();
    await expect(
      flights.run('k', () => {
        throw new Error('sync boom');
      }),
    ).rejects.toThrow('sync boom');
    expect(await flights.run('k', () => Promise.resolve(1))).toBe(1);
  });
});
