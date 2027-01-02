import { execFileSync } from 'node:child_process';
import pg from 'pg';
import {
  getAdminDatabaseUrl,
  getTestDatabaseUrl,
  packageDir,
  testDatabaseName,
} from './testDatabase.js';

/**
 * Creates the test database if it is missing, applies every migration to it,
 * and returns its connection string. Safe to call repeatedly.
 */
/** What a failed child process printed (execFileSync attaches it to the error as Buffers). */
function outputOf(error: unknown): string {
  if (typeof error !== 'object' || error === null) {
    return String(error);
  }
  return ['stdout', 'stderr']
    .map((stream) => {
      const value: unknown = Reflect.get(error, stream);
      return Buffer.isBuffer(value) ? value.toString() : '';
    })
    .join('');
}

export async function prepareTestDatabase(): Promise<string> {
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

  try {
    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: packageDir,
      // Both, because migrations prefer DIRECT_URL, which may point at a live database.
      env: { ...process.env, DATABASE_URL: testUrl, DIRECT_URL: testUrl },
      stdio: 'pipe',
    });
  } catch (error) {
    throw new Error(
      `Applying migrations to the test database failed:\n${outputOf(error)}`,
    );
  }
  return testUrl;
}
