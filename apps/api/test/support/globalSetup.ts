import { prepareTestDatabase } from '@souniqo/database/testing';

/** The e2e tests run against the dedicated souniqotest database, never the development one. */
export default async function setup(): Promise<void> {
  await prepareTestDatabase();
}
