import type { Pool } from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '../src/index.js';
import { getTestDatabaseUrl } from '../src/testing/index.js';

let prisma: PrismaClient | undefined;
let other: PrismaClient | undefined;
afterEach(async () => {
  await prisma?.$disconnect();
  await other?.$disconnect();
  prisma = undefined;
  other = undefined;
});

function createWithPool(): { client: PrismaClient; pool: Pool } {
  const pools: Pool[] = [];
  const client = createPrismaClient(getTestDatabaseUrl(), (created) => {
    pools.push(created);
  });
  const [pool] = pools;
  if (pool === undefined) {
    throw new Error('onPool was not called');
  }
  return { client, pool };
}

describe('createPrismaClient', () => {
  it('hands over the pool it really uses, and closes it on disconnect', async () => {
    const { client, pool } = createWithPool();
    prisma = client;
    await client.$queryRaw`SELECT 1`;
    expect(pool.totalCount).toBe(1);
    await client.$disconnect();
    expect(pool.ended).toBe(true);
  });

  it('survives the server closing an idle connection (a hosted database going to sleep)', async () => {
    const { client, pool } = createWithPool();
    prisma = client;
    other = createPrismaClient(getTestDatabaseUrl());
    const [row] = await client.$queryRaw<
      { pid: number }[]
    >`SELECT pg_backend_pid() AS pid`;
    await other.$queryRaw`SELECT pg_terminate_backend(${row?.pid}::int)`;
    await expect.poll(() => pool.totalCount).toBe(0);
    await expect(client.$queryRaw`SELECT 1 AS ok`).resolves.toEqual([
      { ok: 1 },
    ]);
  });

  it('does not wait forever for a database that does not answer', () => {
    const { client, pool } = createWithPool();
    prisma = client;
    expect(pool.options.connectionTimeoutMillis).toBe(10_000);
  });
});
