import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Integration tests only ever touch this dedicated database, never the development one. */
export const testDatabaseName = 'souniqotest';

/** packages/database, found from this file so it works from src/ and from dist/. */
export const packageDir = fileURLToPath(new URL('../../', import.meta.url));

/** Loads the shared repository `.env` if present (real environment variables win). */
function loadRootEnv(): void {
  const rootEnvFile = path.resolve(packageDir, '../../.env');
  if (existsSync(rootEnvFile)) {
    process.loadEnvFile(rootEnvFile);
  }
}

function withDatabase(connectionString: string, databaseName: string): string {
  const url = new URL(connectionString);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

function requireDatabaseUrl(): string {
  loadRootEnv();
  const base = process.env['DATABASE_URL'];
  if (base === undefined || base === '') {
    throw new Error(
      'DATABASE_URL is not set. Copy .env.example to .env and start Postgres with `pnpm infra:up`.',
    );
  }
  return base;
}

/** Connection string for the dedicated test database, derived from DATABASE_URL. */
export function getTestDatabaseUrl(): string {
  return withDatabase(requireDatabaseUrl(), testDatabaseName);
}

/** Connection string for the server's maintenance database, used to create the test database. */
export function getAdminDatabaseUrl(): string {
  return withDatabase(requireDatabaseUrl(), 'postgres');
}
