import { execFileSync } from 'node:child_process';
import pg from 'pg';
import {
  getAdminDatabaseUrl,
  getTestDatabaseUrl,
  testDatabaseName,
} from './testDatabase.js';

/** Creates the test database if missing and applies every migration to it. */
export default async function setup(): Promise<void> {
  const testUrl = getTestDatabaseUrl();
  const admin = new pg.Client({ connectionString: getAdminDatabaseUrl() });
  try {
    await admin.connect();
  } catch (error) {
    throw new Error(
      `Cannot reach Postgres. Start it with \`pnpm infra:up\`. (${String(error)})`,
    );
  }
  try {
    const existing = await admin.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [testDatabaseName],
    );
    if (existing.rowCount === 0) {
      // The name is a constant defined in this repository, never user input.
      await admin.query(`CREATE DATABASE ${testDatabaseName}`);
    }
  } finally {
    await admin.end();
  }

  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: 'inherit',
  });
}
