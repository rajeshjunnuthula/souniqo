import type { AiSearchFallbackReason } from '@souniqo/contracts';
import { describe, expect, it, vi } from 'vitest';
import { CircuitBreaker } from '../musicProviders/circuitBreaker.js';
import { AiSearchController } from './aiSearchController.js';
import { AiSearchService } from './aiSearchService.js';
import { InterpretationCache } from './interpretationCache.js';
import { InterpretationError, type Interpretation } from './interpretation.js';

const openMs = 1000;
const answer: Interpretation = { searches: ['jazz'], genre: null, mood: null };

function setUp() {
  const clock = { now: 0 };
  const interpret = vi.fn(() => Promise.resolve(answer));
  const take = vi.fn(
    (_userId: string): Promise<AiSearchFallbackReason | undefined> =>
      Promise.resolve(undefined),
  );
  const nothing = () => Promise.resolve({ tracks: [], nextCursor: null });
  const service = new AiSearchService({
    interpreter: { interpret },
    catalog: { search: nothing, trending: nothing, byMood: nothing },
    cache: {
      read: () => Promise.resolve(undefined),
      write: () => Promise.resolve(),
    },
    quota: { take },
    breaker: new CircuitBreaker(
      { failureThreshold: 2, openMs },
      () => clock.now,
    ),
    log: { warn: vi.fn(), error: vi.fn() },
  });
  const failOnce = () =>
    interpret.mockRejectedValueOnce(new InterpretationError('down'));
  return { service, clock, interpret, take, failOnce };
}

describe('AiSearchService', () => {
  it('never gives one person the "limit reached" of another', async () => {
    const { service, take } = setUp();
    take.mockImplementation((userId) =>
      Promise.resolve(userId === 'ann' ? 'personalLimit' : undefined),
    );
    const [ann, bob] = await Promise.all([
      service.search('ann', 'jazz please'),
      service.search('bob', 'jazz please'),
    ]);
    expect(ann).toMatchObject({ reason: 'personalLimit' });
    expect(bob).toMatchObject({ source: 'ai' });
  });

  it('forgets earlier failures once an answer comes', async () => {
    const { service, failOnce } = setUp();
    failOnce();
    await service.search('ann', 'one');
    await service.search('ann', 'two');
    failOnce();
    await service.search('ann', 'three');
    await expect(service.search('ann', 'four')).resolves.toMatchObject({
      source: 'ai',
    });
  });

  it('can still try again after a break when the first to try had no questions left', async () => {
    const { service, clock, take, failOnce } = setUp();
    failOnce();
    await service.search('ann', 'one');
    failOnce();
    await service.search('ann', 'two');
    clock.now = openMs;
    take.mockResolvedValueOnce('personalLimit');
    await service.search('ann', 'three');
    await expect(service.search('bob', 'four')).resolves.toMatchObject({
      source: 'ai',
    });
  });
});

describe('InterpretationCache', () => {
  it('does not use what another model answered', async () => {
    const values = new Map<string, string>();
    const store = {
      get: (key: string) => Promise.resolve(values.get(key)),
      set: (key: string, value: string) => {
        values.set(key, value);
        return Promise.resolve();
      },
      increment: () => Promise.resolve(1),
    };
    const log = { warn: vi.fn(), error: vi.fn() };
    await new InterpretationCache(store, 'old', log).write('jazz', answer);
    await expect(
      new InterpretationCache(store, 'old', log).read('jazz'),
    ).resolves.toEqual(answer);
    await expect(
      new InterpretationCache(store, 'new', log).read('jazz'),
    ).resolves.toBeUndefined();
  });
});

describe('AiSearchController', () => {
  it('counts towards the same per-person limit as normal search', () => {
    const { service, interpret } = setUp();
    const limiter = {
      check: vi.fn((): void => {
        throw new Error('Too many searches');
      }),
    };
    const controller = new AiSearchController(service, limiter);
    expect(() =>
      controller.search(
        { text: 'jazz' },
        {
          userId: 'ann',
          sessionId: 's',
          user: { id: 'ann', email: 'ann@example.com', displayName: 'Ann' },
        },
      ),
    ).toThrow('Too many searches');
    expect(limiter.check).toHaveBeenCalledWith('ann');
    expect(interpret).not.toHaveBeenCalled();
  });
});
