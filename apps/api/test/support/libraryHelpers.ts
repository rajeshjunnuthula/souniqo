import type { PrismaClient, Track } from '@souniqo/database';
import { MusicProvider } from '@souniqo/database';
import request from 'supertest';
import { expect } from 'vitest';
import { authRoutes } from './authRoutes.js';
import { CookieJar } from './cookieJar.js';
import type { TestApp } from './testApp.js';
import { testWebOrigin } from './testEnv.js';

export const libraryPassword = 'correct-horse-battery-staple';

/** Registers a person and returns the cookies that log them in. */
export async function signUp(app: TestApp, email: string): Promise<CookieJar> {
  const jar = new CookieJar();
  const res = await request(app.server)
    .post(authRoutes.register)
    .set('Origin', testWebOrigin)
    .send({ displayName: 'Listener', email, password: libraryPassword });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  jar.update(res);
  return jar;
}

type Method = 'get' | 'put' | 'delete' | 'post' | 'patch';

/** One request as our website would send it: right Origin, and the person's cookies if given. */
export function call(
  app: TestApp,
  method: Method,
  path: string,
  who?: CookieJar,
  body?: object,
) {
  const pathOnly = path.split('?')[0] ?? path;
  let req = request(app.server)[method](path).set('Origin', testWebOrigin);
  const cookie = who?.header(pathOnly) ?? '';
  if (cookie !== '') {
    req = req.set('Cookie', cookie);
  }
  return body === undefined ? req : req.send(body);
}

export interface NewTrack {
  title?: string;
  isStreamable?: boolean;
}

/** Saves songs the way the catalog does, and returns them. */
export async function makeTracks(
  prisma: PrismaClient,
  count: number,
  options: NewTrack = {},
): Promise<Track[]> {
  const made: Track[] = [];
  for (let index = 0; index < count; index++) {
    made.push(
      await prisma.track.create({
        data: {
          provider: MusicProvider.audius,
          providerTrackId: `lib-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
          title: options.title ?? `Song ${index}`,
          artistName: 'An Artist',
          artworkUrl: `https://cdn.example/${index}.jpg`,
          durationMs: 200_000,
          genre: 'Electronic',
          isStreamable: options.isStreamable ?? true,
          metadataUpdatedAt: new Date(),
        },
      }),
    );
  }
  return made;
}

export const missingUuid = '00000000-0000-4000-8000-000000000000';

/** The field names a song may have when it leaves the API in the library. */
export const libraryTrackFields = [
  'albumName',
  'artistName',
  'artworkUrl',
  'durationMs',
  'genre',
  'id',
  'isAvailable',
  'title',
];
