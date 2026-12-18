import { existsSync } from 'node:fs';
import path from 'node:path';

/** Integration tests only ever touch this dedicated database, never the development one. */
export const testDatabaseName = 'souniqotest';

/** Loads the shared repository `.env` if present (real environment variables win). */
function loadRootEnv(): void {
  const rootEnvFile = path.resolve(process.cwd(), '../../.env');
  if (existsSync(rootEnvFile)) {
    process.loadEnvFile(rootEnvFile);
  }
}

function withDatabase(connectionString: string, databaseName: string): string {
  const url = new URL(connectionString);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

/** Connection string for the dedicated test database, derived from DATABASE_URL. */
export function getTestDatabaseUrl(): string {
  loadRootEnv();
  const base = process.env.DATABASE_URL;
  if (!base) {
    throw new Error(
      'DATABASE_URL is not set. Copy .env.example to .env and start Postgres with `pnpm infra:up`.',
    );
  }
  return withDatabase(base, testDatabaseName);
}

/** Connection string for the server's maintenance database, used to create the test database. */
export function getAdminDatabaseUrl(): string {
  loadRootEnv();
  const base = process.env.DATABASE_URL;
  if (!base) {
    throw new Error('DATABASE_URL is not set.');
  }
  return withDatabase(base, 'postgres');
}
