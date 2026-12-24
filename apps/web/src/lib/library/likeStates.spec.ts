import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/apiError';
import { likeStatusBatchSize, LikeStates } from './likeStates';

interface Deferred<Value> {
  promise: Promise<Value>;
  resolve: (value: Value) => void;
  reject: (error: unknown) => void;
}
function deferred<Value>(): Deferred<Value> {
  let resolve: (value: Value) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<Value>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
const ids = (count: number, prefix = 'a'): string[] =>
  Array.from({ length: count }, (_u, n) => `${prefix}${n}`);

function setup() {
  const statusCalls: string[][] = [];
  const statusQueue: Deferred<string[]>[] = [];
  const sent: string[] = [];
  const sendQueue: Deferred<void>[] = [];
  const problems: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const track = async (promise: Promise<void>): Promise<void> => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      await promise;
    } finally {
      inFlight -= 1;
    }
  };
  const api = {
    likeStatus: (trackIds: readonly string[]) => {
      statusCalls.push([...trackIds]);
      const d = deferred<string[]>();
      statusQueue.push(d);
      return d.promise;
    },
    likeTrack: (trackId: string) => {
      sent.push(`like ${trackId}`);
      const d = deferred<void>();
      sendQueue.push(d);
      return track(d.promise);
    },
    unlikeTrack: (trackId: string) => {
      sent.push(`unlike ${trackId}`);
      const d = deferred<void>();
      sendQueue.push(d);
      return track(d.promise);
    },
  };
  const states = new LikeStates({
    api,
    problem: (message) => problems.push(message),
  });
  return {
    states,
    statusCalls,
    statusQueue,
    sent,
    sendQueue,
    problems,
    maxInFlight: () => maxInFlight,
    /** Answers the oldest status question. */
    answerStatus: async (liked: string[]) => {
      statusQueue.shift()?.resolve(liked);
      await settle();
    },
    failStatus: async () => {
      statusQueue.shift()?.reject(new Error('down'));
      await settle();
    },
    finishSend: async () => {
      sendQueue.shift()?.resolve();
      await settle();
    },
    failSend: async (error: unknown) => {
      sendQueue.shift()?.reject(error);
      await settle();
    },
  };
}

describe('asking which songs are liked', () => {
  it('asks once for everything offered in the same moment, without repeats', async () => {
    const t = setup();
    t.states.ensure(['a', 'b']);
    t.states.ensure(['b', 'c']);
    t.states.ensure(['a']);
    await settle();
    expect(t.statusCalls).toEqual([['a', 'b', 'c']]);
  });

  it('records the answer: the liked ones liked, the rest not liked', async () => {
    const t = setup();
    t.states.ensure(['a', 'b', 'c']);
    await settle();
    await t.answerStatus(['b']);
    expect(['a', 'b', 'c'].map((id) => t.states.stateOf(id))).toEqual([
      'notLiked',
      'liked',
      'notLiked',
    ]);
  });

  it('is "unknown" until the answer comes', async () => {
    const t = setup();
    t.states.ensure(['a']);
    await settle();
    expect(t.states.stateOf('a')).toBe('unknown');
    expect(t.states.stateOf('never offered')).toBe('unknown');
  });

  it('does not ask again about songs it knows, or is already asking about', async () => {
    const t = setup();
    t.states.ensure(['a']);
    await settle();
    t.states.ensure(['a']);
    await settle();
    expect(t.statusCalls).toHaveLength(1);
    await t.answerStatus([]);
    t.states.ensure(['a']);
    await settle();
    expect(t.statusCalls).toHaveLength(1);
  });

  it(`splits more than ${likeStatusBatchSize} songs into calls of at most ${likeStatusBatchSize}`, async () => {
    const t = setup();
    t.states.ensure(ids(120));
    await settle();
    expect(t.statusCalls.map((call) => call.length)).toEqual([50, 50, 20]);
    expect(new Set(t.statusCalls.flat()).size).toBe(120);
  });

  it('leaves songs unknown when the question fails, and asks again next time', async () => {
    const t = setup();
    t.states.ensure(['a']);
    await settle();
    await t.failStatus();
    expect(t.states.stateOf('a')).toBe('unknown');
    t.states.ensure(['a']);
    await settle();
    expect(t.statusCalls).toHaveLength(2);
    expect(t.problems).toEqual([]);
  });

  it('learns answers the page already has, without asking', async () => {
    const t = setup();
    t.states.learn(['a', 'b'], true);
    t.states.ensure(['a', 'b']);
    await settle();
    expect(t.statusCalls).toEqual([]);
    expect(t.states.stateOf('a')).toBe('liked');
  });
});

describe('learning what the page already knows', () => {
  it('does not overrule a heart the listener has just pressed', async () => {
    const t = setup();
    t.states.ensure(['a']);
    await settle();
    await t.answerStatus([]);
    t.states.toggle('a');
    t.states.learn(['a'], false);
    expect(t.states.stateOf('a')).toBe('liked');
  });
});

describe('pressing a heart', () => {
  async function known(
    t: ReturnType<typeof setup>,
    liked: string[],
    all = ['a'],
  ) {
    t.states.ensure(all);
    await settle();
    await t.answerStatus(liked);
  }

  it('flips at once and tells the server', async () => {
    const t = setup();
    await known(t, []);
    t.states.toggle('a');
    expect(t.states.stateOf('a')).toBe('liked');
    expect(t.sent).toEqual(['like a']);
    await t.finishSend();
    expect(t.states.stateOf('a')).toBe('liked');
    expect(t.problems).toEqual([]);
  });

  it('unlikes a liked song', async () => {
    const t = setup();
    await known(t, ['a']);
    t.states.toggle('a');
    expect(t.states.stateOf('a')).toBe('notLiked');
    expect(t.sent).toEqual(['unlike a']);
  });

  it('does nothing for a song that is not known yet', async () => {
    const t = setup();
    t.states.toggle('a');
    expect(t.states.stateOf('a')).toBe('unknown');
    expect(t.sent).toEqual([]);
  });

  it('puts the heart back, and says why, when the server refuses', async () => {
    const t = setup();
    await known(t, []);
    t.states.toggle('a');
    await t.failSend(
      new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'x' }),
    );
    expect(t.states.stateOf('a')).toBe('notLiked');
    expect(t.problems).toEqual(["Can't reach SOUNIQO. Check your connection."]);
  });

  it('puts a failed unlike back to liked', async () => {
    const t = setup();
    await known(t, ['a']);
    t.states.toggle('a');
    await t.failSend(new Error('boom'));
    expect(t.states.stateOf('a')).toBe('liked');
    expect(t.problems).toHaveLength(1);
  });

  it('sends one request at a time for a song, and the last press wins', async () => {
    const t = setup();
    await known(t, []);
    t.states.toggle('a'); // like
    t.states.toggle('a'); // unlike
    t.states.toggle('a'); // like again
    expect(t.states.stateOf('a')).toBe('liked');
    expect(t.sent).toEqual(['like a']);
    await t.finishSend();
    // The first request is done; the listener's latest wish (like) matches it, so nothing more is sent.
    expect(t.sent).toEqual(['like a']);
    expect(t.maxInFlight()).toBe(1);
  });

  it('follows up with the final wish when presses made meanwhile ended somewhere else', async () => {
    const t = setup();
    await known(t, []);
    t.states.toggle('a'); // like (sent)
    t.states.toggle('a'); // unlike (waiting)
    await t.finishSend();
    expect(t.sent).toEqual(['like a', 'unlike a']);
    await t.finishSend();
    expect(t.states.stateOf('a')).toBe('notLiked');
    expect(t.maxInFlight()).toBe(1);
  });

  it('goes back to what the server last confirmed if a follow-up fails', async () => {
    const t = setup();
    await known(t, []);
    t.states.toggle('a');
    t.states.toggle('a');
    await t.finishSend();
    await t.failSend(new Error('boom'));
    expect(t.states.stateOf('a')).toBe('liked');
    expect(t.problems).toHaveLength(1);
  });

  it('handles different songs independently, at the same time', async () => {
    const t = setup();
    await known(t, [], ['a', 'b']);
    t.states.toggle('a');
    t.states.toggle('b');
    expect(t.sent).toEqual(['like a', 'like b']);
    expect(t.maxInFlight()).toBe(2);
  });

  it('keeps the pressed heart if an older answer about it arrives late', async () => {
    const t = setup();
    t.states.ensure(['a']);
    await settle();
    t.states.learn(['a'], false);
    t.states.toggle('a');
    await t.answerStatus([]);
    expect(t.states.stateOf('a')).toBe('liked');
  });
});

describe('subscribing and forgetting', () => {
  it('tells listeners about each change until they unsubscribe, and keeps the snapshot while nothing changes', async () => {
    const t = setup();
    const listener = vi.fn();
    const unsubscribe = t.states.subscribe(listener);
    const before = t.states.getSnapshot();
    t.states.learn(['a'], true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(t.states.getSnapshot()).not.toBe(before);
    const after = t.states.getSnapshot();
    t.states.learn(['a'], true);
    expect(t.states.getSnapshot()).toBe(after);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    t.states.learn(['b'], true);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('forgets everything on reset and ignores answers to earlier questions', async () => {
    const t = setup();
    t.states.ensure(['a']);
    await settle();
    t.states.reset();
    await t.answerStatus(['a']);
    expect(t.states.stateOf('a')).toBe('unknown');
    t.states.learn(['b'], true);
    t.states.reset();
    expect(t.states.stateOf('b')).toBe('unknown');
  });

  it('a request that finishes after a reset does not bring a heart back or complain', async () => {
    const t = setup();
    t.states.learn(['a'], false);
    t.states.toggle('a');
    t.states.reset();
    await t.failSend(new Error('boom'));
    expect(t.states.stateOf('a')).toBe('unknown');
    expect(t.problems).toEqual([]);
  });
});
