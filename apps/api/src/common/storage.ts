import { Prisma } from '@souniqo/database';
import { ApiException } from './apiException.js';

export function storageUnavailable(): ApiException {
  return new ApiException(
    503,
    'SERVICE_UNAVAILABLE',
    'The service is temporarily unavailable.',
  );
}

/** Prisma codes that mean "the database cannot be reached right now" (not a bug in a query). */
const databaseUnreachableCodes: readonly string[] = [
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  'P2024',
];

export function isDatabaseUnreachable(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    databaseUnreachableCodes.includes(error.code)
  );
}

/** Runs database work; a database that cannot be reached becomes our own 503, anything else is left alone. */
export async function withStorage<Value>(
  work: () => Promise<Value>,
): Promise<Value> {
  try {
    return await work();
  } catch (error) {
    throw isDatabaseUnreachable(error) ? storageUnavailable() : error;
  }
}
