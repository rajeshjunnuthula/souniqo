import { describe, expect, it } from 'vitest';
import type { KeyValueStore } from '../catalog/keyValueStore.js';
import { MonthlyRequestBudget } from './monthlyRequestBudget.js';

function store(): KeyValueStore & {
  counts: Map<string, number>;
  ttls: number[];
} {
  const counts = new Map<string, number>();
  const ttls: number[] = [];
  return {
    counts,
    ttls,
    get: () => Promise.resolve(undefined),
    set: () => Promise.resolve(),
    increment: (key, ttl) => {
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      ttls.push(ttl);
      return Promise.resolve(next);
    },
  };
}

const settings = { providerName: 'audius', counterTtlSeconds: 3_456_000 };

describe('MonthlyRequestBudget', () => {
  it('counts calls one by one', async () => {
    const budget = new MonthlyRequestBudget(
      store(),
      () => Date.UTC(2026, 11, 22),
      settings,
    );
    expect(await budget.record()).toBe(1);
    expect(await budget.record()).toBe(2);
    expect(await budget.record()).toBe(3);
  });

  it('keeps one counter per provider and per UTC month', async () => {
    const memory = store();
    const clock = { time: Date.UTC(2026, 11, 31, 23, 59) };
    const budget = new MonthlyRequestBudget(memory, () => clock.time, settings);
    await budget.record();
    clock.time = Date.UTC(2027, 0, 1, 0, 0);
    await budget.record();
    expect([...memory.counts.keys()]).toEqual([
      'provider:budget:v1:audius:2026-12',
      'provider:budget:v1:audius:2027-01',
    ]);
  });

  it('makes the counter outlive the month', async () => {
    const memory = store();
    await new MonthlyRequestBudget(memory, () => 0, settings).record();
    expect(memory.ttls).toEqual([3_456_000]);
  });

  it('returns undefined instead of failing when the count cannot be kept', async () => {
    const broken: KeyValueStore = {
      get: () => Promise.resolve(undefined),
      set: () => Promise.resolve(),
      increment: () => Promise.reject(new Error('redis down')),
    };
    expect(
      await new MonthlyRequestBudget(broken, () => 0, settings).record(),
    ).toBeUndefined();
  });
});
