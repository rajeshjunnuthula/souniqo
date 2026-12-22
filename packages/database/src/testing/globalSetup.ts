import { prepareTestDatabase } from './prepareTestDatabase.js';

/** Vitest global setup for this package: the test database exists and is migrated. */
export default async function setup(): Promise<void> {
  await prepareTestDatabase();
}
