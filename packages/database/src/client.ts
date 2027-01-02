import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { PrismaClient } from './generated/client.js';

const poolSettings = {
  // Short, so that a host that pauses the app between requests does not keep connections open.
  idleTimeoutMillis: 5000,
  // Long enough for a sleeping hosted database to wake up, but never an endless wait.
  connectionTimeoutMillis: 10_000,
};

/**
 * Creates a Prisma client on the node-postgres driver adapter (required by Prisma 7).
 * The caller owns the client: call `$disconnect()` on shutdown, which also closes the pool.
 * `onPool` receives the connection pool, for hosts that need to know about it.
 */
export function createPrismaClient(
  connectionString: string,
  onPool?: (pool: Pool) => void,
): PrismaClient {
  const pool = new Pool({ connectionString, ...poolSettings });
  onPool?.(pool);
  return new PrismaClient({
    adapter: new PrismaPg(pool, { disposeExternalPool: true }),
  });
}
