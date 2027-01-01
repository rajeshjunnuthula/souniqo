import { describe, expect, it } from 'vitest';
import { audiusTrack, realAudiusTracks } from './audiusFixtures.js';
import type {
  AudiusHttp,
  JsonOutcome,
  QueryParams,
  RedirectOutcome,
} from './audiusHttp.js';
import { AudiusProvider } from './audiusProvider.js';
import {
  ProviderUnavailableError,
  TrackUnavailableError,
} from './musicProviderErrors.js';

interface Recorded {
  method: 'getJson' | 'getRedirect';
  path: string;
  params: QueryParams | undefined;
}

/** A fake network layer that answers from a fixed script and remembers what it was asked. */
function fakeHttp(answers: {
  json?: JsonOutcome | Error;
  redirect?: RedirectOutcome | Error;
}) {
  const asked: Recorded[] = [];
  const http: AudiusHttp = {
    getJson(path, params) {
      asked.push({ method: 'getJson', path, params });
      const answer = answers.json;
      if (answer === undefined) {
        throw new Error('no JSON answer scripted');
      }
      return answer instanceof Error
        ? Promise.reject(answer)
        : Promise.resolve(answer);
    },
    getRedirect(path, params) {
      asked.push({ method: 'getRedirect', path, params });
      const answer = answers.redirect;
      if (answer === undefined) {
        throw new Error('no redirect answer scripted');
      }
      return answer instanceof Error
        ? Promise.reject(answer)
        : Promise.resolve(answer);
    },
  };
  return { http, asked };
}

const json = (body: unknown): JsonOutcome => ({ kind: 'json', body });
const rejected = (status: number): { kind: 'rejected'; status: number } => ({
  kind: 'rejected',
  status,
});
const streamRequestUrl =
  'https://api.audius.co/v1/tracks/abc12/stream?app_name=souniqo';

async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected a failure');
}

describe('AudiusProvider.searchTracks', () => {
  it('asks Audius for the query, limit and offset, and answers in our shape', async () => {
    const { http, asked } = fakeHttp({
      json: json({ data: realAudiusTracks }),
    });
    const page = await new AudiusProvider(http).searchTracks('lofi', {
      limit: 20,
      offset: 40,
    });
    expect(asked).toEqual([
      {
        method: 'getJson',
        path: '/v1/tracks/search',
        params: { query: 'lofi', limit: 20, offset: 40 },
      },
    ]);
    expect(page.fetchedCount).toBe(2);
    expect(page.skippedCount).toBe(0);
    expect(page.tracks.map((track) => track.providerTrackId)).toEqual([
      'YmJWK',
      expect.any(String),
    ]);
  });

  it('keeps the search text as a value, never in the path', async () => {
    const { http, asked } = fakeHttp({ json: json({ data: [] }) });
    await new AudiusProvider(http).searchTracks('../../admin?x=1', {
      limit: 5,
      offset: 0,
    });
    expect(asked[0]?.path).toBe('/v1/tracks/search');
    expect(asked[0]?.params?.['query']).toBe('../../admin?x=1');
  });

  it('skips bad items, counts them, and still tells us how many arrived', async () => {
    const { http } = fakeHttp({
      json: json({
        data: [
          audiusTrack({ id: 'a' }),
          null,
          audiusTrack({ id: 'b', duration: 0 }),
          audiusTrack({ id: 'c' }),
        ],
      }),
    });
    const page = await new AudiusProvider(http).searchTracks('x', {
      limit: 4,
      offset: 0,
    });
    expect(page.tracks.map((track) => track.providerTrackId)).toEqual([
      'a',
      'c',
    ]);
    expect(page.fetchedCount).toBe(4);
    expect(page.skippedCount).toBe(2);
  });

  it('passes unplayable tracks up, flagged (the catalog decides what to hide)', async () => {
    const { http } = fakeHttp({
      json: json({ data: [audiusTrack({ id: 'a', is_delete: true })] }),
    });
    const page = await new AudiusProvider(http).searchTracks('x', {
      limit: 1,
      offset: 0,
    });
    expect(page.tracks[0]?.isStreamable).toBe(false);
  });

  it('accepts an empty result', async () => {
    const { http } = fakeHttp({ json: json({ data: [] }) });
    expect(
      await new AudiusProvider(http).searchTracks('x', { limit: 1, offset: 0 }),
    ).toEqual({
      tracks: [],
      fetchedCount: 0,
      skippedCount: 0,
    });
  });

  it.each([
    ['not an object', 'oops'],
    ['null', null],
    ['no data field', { items: [] }],
    ['data that is not a list', { data: { a: 1 } }],
    ['data that is null', { data: null }],
  ])(
    'treats an answer that is %s as the service failing',
    async (_name, body) => {
      const { http } = fakeHttp({ json: json(body) });
      expect(
        await failureOf(
          new AudiusProvider(http).searchTracks('x', { limit: 1, offset: 0 }),
        ),
      ).toBeInstanceOf(ProviderUnavailableError);
    },
  );

  it.each([400, 401, 403, 404])(
    'treats a %i for a whole search as the service failing',
    async (status) => {
      const { http } = fakeHttp({ json: rejected(status) });
      expect(
        await failureOf(
          new AudiusProvider(http).searchTracks('x', { limit: 1, offset: 0 }),
        ),
      ).toBeInstanceOf(ProviderUnavailableError);
    },
  );

  it('lets a failure from the network layer through unchanged', async () => {
    const failure = new ProviderUnavailableError('down');
    const { http } = fakeHttp({ json: failure });
    expect(
      await failureOf(
        new AudiusProvider(http).searchTracks('x', { limit: 1, offset: 0 }),
      ),
    ).toBe(failure);
  });
});

describe('AudiusProvider.getByMood', () => {
  it('asks for the most played songs with the label of the mood', async () => {
    const { http, asked } = fakeHttp({ json: json({ data: [] }) });
    await new AudiusProvider(http).getByMood({
      mood: 'sad',
      genre: 'Jazz',
      limit: 50,
      offset: 0,
    });
    expect(asked).toEqual([
      {
        method: 'getJson',
        path: '/v1/tracks/search',
        params: {
          query: '',
          mood: 'Melancholy',
          genre: 'Jazz',
          sort_method: 'popular',
          limit: 50,
          offset: 0,
        },
      },
    ]);
  });
});

describe('AudiusProvider.getTrending', () => {
  it('asks for trending with the genre when there is one', async () => {
    const { http, asked } = fakeHttp({ json: json({ data: [audiusTrack()] }) });
    await new AudiusProvider(http).getTrending({
      genre: 'Electronic',
      limit: 10,
      offset: 0,
    });
    expect(asked[0]).toEqual({
      method: 'getJson',
      path: '/v1/tracks/trending',
      params: { genre: 'Electronic', limit: 10, offset: 0 },
    });
  });

  it('leaves the genre out when there is none', async () => {
    const { http, asked } = fakeHttp({ json: json({ data: [] }) });
    await new AudiusProvider(http).getTrending({ limit: 10, offset: 0 });
    expect(asked[0]?.params).toEqual({
      genre: undefined,
      limit: 10,
      offset: 0,
    });
  });
});

describe('AudiusProvider.getTrack', () => {
  it('returns the track in our shape', async () => {
    const { http, asked } = fakeHttp({
      json: json({ data: audiusTrack({ id: 'abc12' }) }),
    });
    const track = await new AudiusProvider(http).getTrack('abc12');
    expect(asked[0]?.path).toBe('/v1/tracks/abc12');
    expect(track).toMatchObject({
      provider: 'audius',
      providerTrackId: 'abc12',
      title: 'A Song',
    });
  });

  it.each([400, 404, 410])(
    'says "no such track" (undefined) for a %i',
    async (status) => {
      const { http } = fakeHttp({ json: rejected(status) });
      expect(await new AudiusProvider(http).getTrack('abc12')).toBeUndefined();
    },
  );

  it.each([401, 403, 422])(
    'treats a %i as the service failing, not as a missing track',
    async (status) => {
      const { http } = fakeHttp({ json: rejected(status) });
      expect(
        await failureOf(new AudiusProvider(http).getTrack('abc12')),
      ).toBeInstanceOf(ProviderUnavailableError);
    },
  );

  it('says "no such track" for a track that is too broken to use', async () => {
    const { http } = fakeHttp({
      json: json({ data: audiusTrack({ user: {} }) }),
    });
    expect(await new AudiusProvider(http).getTrack('abc12')).toBeUndefined();
  });

  it('treats an answer without a data field as the service failing', async () => {
    const { http } = fakeHttp({ json: json({ nothing: true }) });
    expect(
      await failureOf(new AudiusProvider(http).getTrack('abc12')),
    ).toBeInstanceOf(ProviderUnavailableError);
  });

  it.each([
    '',
    '../x',
    'a/b',
    'a?b=1',
    'a b',
    'a#b',
    '%2e%2e',
    'x'.repeat(65),
    'é',
  ])('never builds a URL from the odd id %j', async (id) => {
    const { http, asked } = fakeHttp({ json: json({ data: audiusTrack() }) });
    expect(await new AudiusProvider(http).getTrack(id)).toBeUndefined();
    expect(asked).toEqual([]);
  });
});

describe('AudiusProvider.resolveStream', () => {
  const signed =
    'https://creatornode.audius.co/tracks/cidstream/Qm123?signature=abc';

  it('returns the address Audius redirects to', async () => {
    const { http, asked } = fakeHttp({
      redirect: {
        kind: 'redirect',
        location: signed,
        requestUrl: streamRequestUrl,
      },
    });
    expect(await new AudiusProvider(http).resolveStream('abc12')).toEqual({
      url: signed,
    });
    expect(asked).toEqual([
      {
        method: 'getRedirect',
        path: '/v1/tracks/abc12/stream',
        params: undefined,
      },
    ]);
  });

  it.each([400, 403, 404, 410])(
    'says the track cannot be played when Audius answers %i',
    async (status) => {
      const { http } = fakeHttp({ redirect: rejected(status) });
      expect(
        await failureOf(new AudiusProvider(http).resolveStream('abc12')),
      ).toBeInstanceOf(TrackUnavailableError);
    },
  );

  it.each([401, 422])('treats a %i as the service failing', async (status) => {
    const { http } = fakeHttp({ redirect: rejected(status) });
    expect(
      await failureOf(new AudiusProvider(http).resolveStream('abc12')),
    ).toBeInstanceOf(ProviderUnavailableError);
  });

  it.each([
    ['http', 'http://creatornode.audius.co/x'],
    ['an IP address', 'https://203.0.113.9/x'],
    ['localhost', 'https://localhost/x'],
    ['credentials', 'https://u:p@creatornode.audius.co/x'],
    ['a javascript address', 'javascript:alert(1)'],
  ])('will not hand a browser %s', async (_name, location) => {
    const { http } = fakeHttp({
      redirect: { kind: 'redirect', location, requestUrl: streamRequestUrl },
    });
    expect(
      await failureOf(new AudiusProvider(http).resolveStream('abc12')),
    ).toBeInstanceOf(ProviderUnavailableError);
  });

  it('refuses an odd id without asking Audius anything', async () => {
    const { http, asked } = fakeHttp({ redirect: rejected(404) });
    expect(
      await failureOf(new AudiusProvider(http).resolveStream('../admin')),
    ).toBeInstanceOf(TrackUnavailableError);
    expect(asked).toEqual([]);
  });

  it('does not keep the address anywhere: asking twice asks Audius twice', async () => {
    const { http, asked } = fakeHttp({
      redirect: {
        kind: 'redirect',
        location: signed,
        requestUrl: streamRequestUrl,
      },
    });
    const provider = new AudiusProvider(http);
    await provider.resolveStream('abc12');
    await provider.resolveStream('abc12');
    expect(asked).toHaveLength(2);
  });
});
