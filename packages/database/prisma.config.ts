import { existsSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'prisma/config';

// Use the shared repository `.env` (real environment variables win).
// Prisma commands run from packages/database, so the root is two levels up.
const rootEnvFile = path.resolve(process.cwd(), '../../.env');
if (existsSync(rootEnvFile)) {
  process.loadEnvFile(rootEnvFile);
}

// Migrations need a direct connection. A hosted database often gives the app a pooled address
// in DATABASE_URL, so the direct one can be set separately.
const databaseUrl = process.env['DIRECT_URL'] ?? process.env['DATABASE_URL'];

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  // `prisma generate` does not connect, so a missing value is fine there;
  // migrate commands fail with a clear message if it is unset.
  datasource: databaseUrl === undefined ? {} : { url: databaseUrl },
});
