import { existsSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/**
 * Environment configuration for the API. The process refuses to start when
 * a required value is missing or malformed.
 *
 * Note: apps/worker has its own copy of the loading helper. If a third
 * consumer appears, move both into a shared package.
 */
export const envSchema = z.object({
  APP_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['error', 'warn', 'info', 'debug']).default('info'),
  API_HOST: z.string().min(1).default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  WEB_ORIGIN: z.url(),
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\/.+/, 'must start with postgresql://'),
  REDIS_URL: z.string().regex(/^rediss?:\/\/.+/, 'must start with redis://'),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(
      `Invalid environment configuration:\n${problems}\nCopy .env.example to .env and fill in the values.`,
    );
  }
  return result.data;
}

const maxParentLevels = 4;

/** Looks for `.env` upward from `startDir`, stopping at the workspace root. */
export function findEnvFile(startDir: string): string | undefined {
  let dir = startDir;
  for (let level = 0; level <= maxParentLevels; level++) {
    const candidate = path.join(dir, '.env');
    if (existsSync(candidate)) {
      return candidate;
    }
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) {
      return undefined;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return undefined;
    }
    dir = parent;
  }
  return undefined;
}

/** Loads the repository `.env` if present (real environment variables win). */
export function loadEnv(): Env {
  const file = findEnvFile(process.cwd());
  if (file) {
    process.loadEnvFile(file);
  }
  return parseEnv(process.env);
}
