import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPrismaClient, MusicProvider, UserStatus } from '../src/index.js';
import {
  getTestDatabaseUrl,
  testDatabaseName,
} from '../src/testing/testDatabase.js';

const connectionString = getTestDatabaseUrl();
const prisma = createPrismaClient(connectionString);
const rawPool = new pg.Pool({ connectionString });

const newUser = (emailNormalized: string) => ({
  emailNormalized,
  passwordHash: 'argon2id-hash-placeholder',
  displayName: 'Test User',
});

const newTrack = (providerTrackId: string, durationMs = 180000) => ({
  provider: MusicProvider.audius,
  providerTrackId,
  title: 'A Song',
  artistName: 'An Artist',
  durationMs,
  isStreamable: true,
  metadataUpdatedAt: new Date(),
});

const inOneHour = () => new Date(Date.now() + 60 * 60 * 1000);

beforeAll(() => {
  // Safety net: these tests delete rows, so they must never run on the dev database.
  expect(new URL(connectionString).pathname).toBe(`/${testDatabaseName}`);
});

beforeEach(async () => {
  await prisma.userSession.deleteMany();
  await prisma.user.deleteMany();
  await prisma.track.deleteMany();
});

afterAll(async () => {
  await prisma.$disconnect();
  await rawPool.end();
});

describe('naming and column types (ADR-015)', () => {
  it('uses camelCase table names', async () => {
    const { rows } = await rawPool.query<{ tableName: string }>(
      `SELECT table_name AS "tableName" FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name <> '_prisma_migrations'
       ORDER BY table_name`,
    );
    expect(rows.map((row) => row.tableName)).toEqual([
      'dailyTrackStats',
      'playbackEvents',
      'playlistTracks',
      'playlists',
      'tracks',
      'userSessions',
      'userTrackLikes',
      'userTrackPlays',
      'users',
    ]);
  });

  it('uses camelCase column names on every table', async () => {
    const { rows } = await rawPool.query<{ columnName: string }>(
      `SELECT column_name AS "columnName" FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name <> '_prisma_migrations'`,
    );
    const notCamelCase = rows
      .map((row) => row.columnName)
      .filter((name) => !/^[a-z][a-zA-Z0-9]*$/.test(name));
    expect(notCamelCase).toEqual([]);
  });

  it('stores every timestamp with a time zone', async () => {
    const { rows } = await rawPool.query<{ columnName: string }>(
      `SELECT column_name AS "columnName" FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name <> '_prisma_migrations'
         AND data_type = 'timestamp without time zone'`,
    );
    expect(rows).toEqual([]);
  });
});

describe('users', () => {
  it('creates a user with defaults (uuid id, active status, timestamps)', async () => {
    const user = await prisma.user.create({ data: newUser('a@example.com') });
    expect(user.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-/); // UUID v7
    expect(user.status).toBe(UserStatus.active);
    expect(user.createdAt).toBeInstanceOf(Date);
    expect(user.updatedAt).toBeInstanceOf(Date);
  });

  it('rejects a second account with the same normalized email', async () => {
    await prisma.user.create({ data: newUser('same@example.com') });
    await expect(
      prisma.user.create({ data: newUser('same@example.com') }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('rejects an email that was not normalized before saving', async () => {
    await expect(
      prisma.user.create({ data: newUser('Mixed@Example.com') }),
    ).rejects.toThrow();
    await expect(
      prisma.user.create({ data: newUser(' padded@example.com ') }),
    ).rejects.toThrow();
    await expect(prisma.user.create({ data: newUser('') })).rejects.toThrow();
    expect(await prisma.user.count()).toBe(0);
  });
});

describe('userSessions', () => {
  it('rejects a duplicate refresh token hash', async () => {
    const user = await prisma.user.create({ data: newUser('s@example.com') });
    const session = {
      userId: user.id,
      familyId: user.id,
      refreshTokenHash: 'hash-1',
      expiresAt: inOneHour(),
    };
    await prisma.userSession.create({ data: session });
    await expect(
      prisma.userSession.create({ data: session }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('rejects a session for a user that does not exist', async () => {
    await expect(
      prisma.userSession.create({
        data: {
          userId: '019b2c00-0000-7000-8000-000000000000',
          familyId: '019b2c00-0000-7000-8000-000000000001',
          refreshTokenHash: 'orphan',
          expiresAt: inOneHour(),
        },
      }),
    ).rejects.toThrow();
  });

  it('deletes a user’s sessions when the user is deleted', async () => {
    const user = await prisma.user.create({ data: newUser('c@example.com') });
    await prisma.userSession.createMany({
      data: ['one', 'two'].map((name) => ({
        userId: user.id,
        familyId: user.id,
        refreshTokenHash: `hash-${name}`,
        expiresAt: inOneHour(),
      })),
    });
    expect(await prisma.userSession.count()).toBe(2);

    await prisma.user.delete({ where: { id: user.id } });
    expect(await prisma.userSession.count()).toBe(0);
  });
});

describe('tracks', () => {
  it('stores a track and keeps optional fields empty', async () => {
    const track = await prisma.track.create({ data: newTrack('abc') });
    expect(track.albumName).toBeNull();
    expect(track.artworkUrl).toBeNull();
    expect(track.genre).toBeNull();
  });

  it('rejects the same provider track twice', async () => {
    await prisma.track.create({ data: newTrack('dup') });
    await expect(
      prisma.track.create({ data: newTrack('dup') }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('rejects a negative duration', async () => {
    await expect(
      prisma.track.create({ data: newTrack('neg', -1) }),
    ).rejects.toThrow();
  });
});
