import {
  aiSearchResponseSchema,
  aiSearchTextMaxLength,
  apiErrorResponseSchema,
  searchQueryMaxLength,
} from '@souniqo/contracts';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { aiSearchSettings } from '../src/aiSearch/aiSearchSettings.js';
import {
  InterpretationError,
  type Interpretation,
  type SearchInterpreter,
} from '../src/aiSearch/interpretation.js';
import type {
  PageRequest,
  ProviderTrack,
  ProviderTrackPage,
} from '../src/musicProviders/musicProvider.js';
import { ProviderUnavailableError } from '../src/musicProviders/musicProviderErrors.js';
import { rateLimits } from '../src/rateLimit/rateLimits.js';
import type { CookieJar } from './support/cookieJar.js';
import {
  FakeMusicProvider,
  MemoryKeyValueStore,
  providerTrack,
} from './support/fakeMusicProvider.js';
import { call, signUp } from './support/libraryHelpers.js';
import {
  createTestApp,
  resetAuthTables,
  type TestApp,
} from './support/testApp.js';

const path = '/v1/ai/music-search';
const sentence = 'calm piano for studying';

/** Each search finds its own songs; a search listed in `broken` fails. */
class SearchableProvider extends FakeMusicProvider {
  found: Record<string, ProviderTrack[]> = {};
  broken: string[] = [];

  override searchTracks(
    query: string,
    page: PageRequest,
  ): Promise<ProviderTrackPage> {
    this.calls.search.push({ query, page });
    if (this.broken.includes(query)) {
      return Promise.reject(new ProviderUnavailableError('down'));
    }
    const tracks = (this.found[query] ?? []).slice(0, page.limit);
    return Promise.resolve({
      tracks,
      fetchedCount: tracks.length,
      skippedCount: 0,
    });
  }
}

class FakeInterpreter implements SearchInterpreter {
  readonly asked: unknown[][] = [];
  answer: Interpretation | Error = {
    searches: ['calm piano', 'study music'],
    genre: null,
    mood: null,
  };

  interpret(...args: [string]): Promise<Interpretation> {
    this.asked.push(args);
    return this.answer instanceof Error
      ? Promise.reject(this.answer)
      : Promise.resolve(this.answer);
  }
}

let ctx: TestApp | undefined;
afterEach(async () => {
  if (ctx !== undefined) {
    await resetAuthTables(ctx.prisma);
    await ctx.prisma.track.deleteMany();
    await ctx.close();
    ctx = undefined;
  }
});

async function start(
  env: Record<string, string> = {},
  { hasInterpreter = true }: { hasInterpreter?: boolean } = {},
) {
  const provider = new SearchableProvider();
  provider.found = {
    'calm piano': [providerTrack('p1'), providerTrack('p2')],
    'study music': [providerTrack('s1'), providerTrack('p1')],
    [sentence]: [providerTrack('plain')],
  };
  const ai = new FakeInterpreter();
  const redis = new MemoryKeyValueStore();
  const app = await createTestApp(env, {
    musicProvider: provider,
    keyValueStore: redis,
    ...(hasInterpreter ? { searchInterpreter: ai } : {}),
  });
  ctx = app;
  await resetAuthTables(app.prisma);
  await app.prisma.track.deleteMany();
  const ann = await signUp(app, 'ann@example.com');
  const post = (who: CookieJar | undefined, body: object) =>
    call(app, 'post', path, who, body);
  const find = async (who: CookieJar, text = sentence) => {
    const res = await post(who, { text });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const { tracks, ...rest } = aiSearchResponseSchema.parse(res.body).data;
    return { ...rest, titles: tracks.map((track) => track.title) };
  };
  return { app, provider, ai, redis, ann, post, find };
}

const plainResult = (reason: string) => ({
  source: 'normalSearch',
  reason,
  titles: ['Song plain'],
});
const otherSentence = (index: number): string => `sentence ${index}`;

describe('POST /v1/ai/music-search', () => {
  it('finds real songs for the searches the AI chose, mixed and each once', async () => {
    const { ann, find } = await start();
    await expect(find(ann)).resolves.toEqual({
      source: 'ai',
      searches: ['calm piano', 'study music'],
      mood: null,
      titles: ['Song p1', 'Song s1', 'Song p2'],
    });
  });

  it('gives the AI the sentence and nothing else', async () => {
    const { ann, ai, find } = await start();
    await find(ann, '  calm piano \n for studying ');
    expect(ai.asked).toEqual([[sentence]]);
  });

  it('needs a login, our website and a sentence', async () => {
    const { app, ann, ai, post } = await start();
    expect((await post(undefined, { text: sentence })).status).toBe(401);
    const foreign = await request(app.server)
      .post(path)
      .set('Origin', 'https://evil.example')
      .set('Cookie', ann.header(path))
      .send({ text: sentence });
    expect(foreign.status).toBe(403);
    for (const body of [
      {},
      { text: '  ' },
      { text: 'a'.repeat(aiSearchTextMaxLength + 1) },
    ]) {
      const res = await post(ann, body);
      expect(res.status).toBe(400);
      expect(apiErrorResponseSchema.parse(res.body).error.code).toBe(
        'VALIDATION_ERROR',
      );
    }
    expect(ai.asked).toEqual([]);
  });

  it('asks once about the same sentence, whoever types it and however', async () => {
    const { app, ann, ai, redis, find } = await start({
      AI_SEARCHES_PER_PERSON_PER_DAY: '1',
    });
    const bob = await signUp(app, 'bob@example.com');
    const first = await find(ann);
    await expect(find(ann, 'Calm PIANO for studying')).resolves.toEqual(first);
    await expect(find(bob)).resolves.toEqual(first);
    expect(ai.asked).toHaveLength(1);
    // The saved answer cost bob nothing, so his one question is still his.
    await expect(find(bob, otherSentence(1))).resolves.toMatchObject({
      source: 'ai',
    });
    // Nothing readable about the sentence is kept with the answer.
    const saved = [...redis.values].filter(([key]) =>
      key.startsWith('aiSearch:'),
    );
    expect(JSON.stringify(saved)).not.toContain(sentence);
  });

  it('asks once when search is pressed twice', async () => {
    const { ann, ai, find } = await start();
    await Promise.all([find(ann), find(ann)]);
    expect(ai.asked).toHaveLength(1);
  });
});

describe('when the AI cannot help, a normal search answers', () => {
  it('without a key', async () => {
    const { ann, find } = await start({}, { hasInterpreter: false });
    await expect(find(ann)).resolves.toEqual(plainResult('unavailable'));
  });

  it('when the AI fails, and that is not remembered', async () => {
    const { ann, ai, find } = await start();
    const { answer } = ai;
    ai.answer = new InterpretationError('down');
    await expect(find(ann)).resolves.toEqual(plainResult('unavailable'));
    ai.answer = answer;
    await expect(find(ann)).resolves.toMatchObject({ source: 'ai' });
  });

  it('when the sentence is not about music', async () => {
    const { ann, ai, find } = await start();
    ai.answer = { searches: [], genre: null, mood: null };
    await expect(find(ann)).resolves.toEqual(plainResult('notMusic'));
  });

  it('when the person has used up today, without stopping anyone else', async () => {
    const { app, ann, ai, find } = await start({
      AI_SEARCHES_PER_PERSON_PER_DAY: '2',
    });
    await find(ann, otherSentence(1));
    await find(ann, otherSentence(2));
    await expect(find(ann)).resolves.toEqual(plainResult('personalLimit'));
    expect(ai.asked).toHaveLength(2);
    const bob = await signUp(app, 'bob@example.com');
    await expect(find(bob)).resolves.toMatchObject({ source: 'ai' });
  });

  it('when the whole app has used up today', async () => {
    const { ann, ai, find } = await start({ AI_SEARCHES_PER_DAY: '1' });
    await find(ann, otherSentence(1));
    await expect(find(ann)).resolves.toEqual(plainResult('appLimit'));
    expect(ai.asked).toHaveLength(1);
  });

  it('when Redis is down', async () => {
    const { ann, ai, redis, find } = await start();
    const broken = () => Promise.reject(new Error('Redis is down'));
    redis.get = broken;
    redis.set = broken;
    redis.increment = broken;
    await expect(find(ann)).resolves.toEqual(plainResult('unavailable'));
    expect(ai.asked).toEqual([]);
  });

  it('stops asking after several failures, and that costs nobody a question', async () => {
    const { ann, ai, redis, find } = await start();
    ai.answer = new InterpretationError('down');
    const { failureThreshold } = aiSearchSettings.breaker;
    for (let index = 0; index < failureThreshold; index++) {
      await find(ann, otherSentence(index));
    }
    const counts = () =>
      [...redis.values].filter(([key]) => key.startsWith('aiSearch:count'));
    const before = counts();
    await expect(find(ann)).resolves.toEqual(plainResult('unavailable'));
    expect(ai.asked).toHaveLength(failureThreshold);
    expect(counts()).toEqual(before);
  });

  it('and tries a few words at a time when the whole sentence finds nothing', async () => {
    const { ann, provider, find } = await start({}, { hasInterpreter: false });
    provider.found['rainy night'] = [providerTrack('rain')];
    await expect(
      find(ann, 'sad songs for a rainy night'),
    ).resolves.toMatchObject({ titles: ['Song rain'] });
    expect(provider.calls.search.map(({ query }) => query)).toEqual([
      'sad songs for a rainy night',
      'sad rainy',
      'rainy night',
    ]);
  });

  it('but not for a sentence that is not about music', async () => {
    const { ann, ai, provider, find } = await start();
    ai.answer = { searches: [], genre: null, mood: null };
    await expect(
      find(ann, 'what is the capital of France'),
    ).resolves.toMatchObject({ titles: [] });
    expect(provider.calls.search).toHaveLength(1);
  });

  it('with a long sentence cut to what normal search accepts', async () => {
    const { ann, provider, find } = await start({}, { hasInterpreter: false });
    await find(ann, 'a'.repeat(aiSearchTextMaxLength));
    expect(provider.calls.search[0]?.query).toBe(
      'a'.repeat(searchQueryMaxLength),
    );
  });
});

describe('the songs', () => {
  it('leave a failed search out', async () => {
    const { ann, provider, find } = await start();
    provider.broken = ['study music'];
    await expect(find(ann)).resolves.toMatchObject({
      source: 'ai',
      titles: ['Song p1', 'Song p2'],
    });
  });

  it('are a 502 when the music service fails every search', async () => {
    const { ann, provider, post } = await start();
    provider.broken = ['calm piano', 'study music'];
    const res = await post(ann, { text: sentence });
    expect(res.status).toBe(502);
    expect(apiErrorResponseSchema.parse(res.body).error.code).toBe(
      'UPSTREAM_UNAVAILABLE',
    );
  });

  it('are filled up with popular ones of the genre, after the ones found', async () => {
    const { ann, ai, provider, find } = await start();
    ai.answer = { searches: ['calm piano'], genre: 'Classical', mood: null };
    provider.tracks = [providerTrack('popular'), providerTrack('p2')];
    await expect(find(ann)).resolves.toMatchObject({
      titles: ['Song p1', 'Song p2', 'Song popular'],
    });
    expect(provider.calls.trending[0]?.genre).toBe('Classical');
  });

  it('are still given when the popular ones cannot be loaded', async () => {
    const { ann, ai, provider, find } = await start();
    ai.answer = { searches: ['calm piano'], genre: 'Classical', mood: null };
    provider.mode = 'down';
    await expect(find(ann)).resolves.toMatchObject({
      titles: ['Song p1', 'Song p2'],
    });
  });

  it('leave podcasts out, unless that is what was asked for', async () => {
    const { ann, ai, provider, find } = await start();
    provider.found['calm piano'] = [
      providerTrack('talk', { genre: 'Podcasts' }),
      providerTrack('music'),
    ];
    ai.answer = { searches: ['calm piano'], genre: null, mood: null };
    await expect(find(ann)).resolves.toMatchObject({ titles: ['Song music'] });
    ai.answer = { searches: ['calm piano'], genre: 'Podcasts', mood: null };
    await expect(find(ann, 'a talk')).resolves.toMatchObject({
      titles: ['Song talk', 'Song music'],
    });
  });
});

describe('moods', () => {
  const sad = { searches: ['calm piano'], genre: null, mood: 'sad' } as const;

  it('mix in popular songs of the mood the AI chose, and say so', async () => {
    const { ann, ai, provider, find } = await start();
    ai.answer = { ...sad, searches: [...sad.searches], genre: 'Jazz' };
    provider.moodTracks = [providerTrack('tears'), providerTrack('rain')];
    await expect(find(ann, 'i miss my ex')).resolves.toMatchObject({
      mood: 'sad',
      titles: ['Song p1', 'Song tears', 'Song p2', 'Song rain'],
    });
    expect(provider.calls.mood).toMatchObject([{ mood: 'sad', genre: 'Jazz' }]);
  });

  it('are an extra: the searches still answer when they cannot be loaded', async () => {
    const { ann, ai, provider, find } = await start();
    ai.answer = { ...sad, searches: [...sad.searches] };
    provider.mode = 'down';
    await expect(find(ann)).resolves.toMatchObject({
      titles: ['Song p1', 'Song p2'],
    });
  });

  it('are understood without the AI when the search is just a mood', async () => {
    const { ann, provider, find } = await start({}, { hasInterpreter: false });
    provider.moodTracks = [providerTrack('tears')];
    provider.found['sad songs'] = [providerTrack('title')];
    await expect(find(ann, 'sad songs')).resolves.toEqual({
      source: 'normalSearch',
      reason: 'unavailable',
      titles: ['Song tears', 'Song title'],
    });
    expect(provider.calls.mood).toMatchObject([{ mood: 'sad' }]);
  });
});

describe('one artist', () => {
  const byOne = ['o1', 'o2', 'o3'].map((id) =>
    providerTrack(id, { artistName: 'Nina' }),
  );

  it('gets two places at most', async () => {
    const { ann, ai, provider, find } = await start();
    ai.answer = { searches: ['calm piano'], genre: null, mood: null };
    provider.found['calm piano'] = byOne;
    await expect(find(ann)).resolves.toMatchObject({
      titles: ['Song o1', 'Song o2'],
    });
  });

  it('gets more when that is who was asked for', async () => {
    const { ann, ai, provider, find } = await start();
    ai.answer = { searches: ['nina calm piano'], genre: null, mood: null };
    provider.found['nina calm piano'] = byOne;
    await expect(find(ann)).resolves.toMatchObject({
      titles: ['Song o1', 'Song o2', 'Song o3'],
    });
  });
});

it(`allows ${rateLimits.aiSearch.limit} a minute from one address`, async () => {
  const { ann, post } = await start({ RATE_LIMIT_ENABLED: 'true' });
  for (let index = 0; index < rateLimits.aiSearch.limit; index++) {
    expect((await post(ann, { text: sentence })).status).toBe(200);
  }
  expect((await post(ann, { text: sentence })).status).toBe(429);
});
