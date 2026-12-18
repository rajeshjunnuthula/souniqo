import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/client.js';

/**
 * Creates a Prisma client on the node-postgres driver adapter (required by Prisma 7).
 * The caller owns the client: call `$disconnect()` on shutdown.
 */
export function createPrismaClient(connectionString: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}
