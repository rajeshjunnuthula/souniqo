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
export const envSchema = z
  .object({
    APP_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    LOG_LEVEL: z.enum(['error', 'warn', 'info', 'debug']).default('info'),
    API_HOST: z.string().min(1).default('127.0.0.1'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    WEB_ORIGIN: z.url(),
    DATABASE_URL: z
      .string()
      .regex(/^postgres(ql)?:\/\/.+/, 'must start with postgresql://'),
    REDIS_URL: z.string().regex(/^rediss?:\/\/.+/, 'must start with redis://'),

    // Authentication
    JWT_ACCESS_SECRET: z
      .string()
      .min(32, 'must be at least 32 characters')
      .refine(
        (value) => !value.startsWith('change-me'),
        'replace the placeholder with a random secret',
      ),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(5)
      .max(3600)
      .default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    // A just-rotated refresh token is answered with "retry" (not "theft") for this long.
    REFRESH_GRACE_SECONDS: z.coerce.number().int().min(0).max(60).default(10),
    // Where the website exposes this API (the Next.js proxy path). Scopes the refresh cookie.
    API_PUBLIC_PATH: z
      .string()
      .regex(/^(\/[a-z0-9-]+)*$/, 'must look like /api, or be empty')
      .default('/api'),
    // How many reverse proxies in front of the API to trust for the client IP (0 = none).
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    // The music service. Only the address (origin) is used; it must be https.
    AUDIUS_API_URL: z
      .url()
      .refine(
        (value) => value.startsWith('https://'),
        'must start with https://',
      )
      .transform((value) => new URL(value).origin)
      .default('https://api.audius.co'),
    // Calls per month the music service's plan allows. Warnings start at 80% of it.
    AUDIUS_MONTHLY_REQUEST_LIMIT: z.coerce
      .number()
      .int()
      .min(1000)
      .max(100_000_000)
      .default(500_000),
    // AI search. Without a key it is off, and every AI search is a normal search.
    GEMINI_API_KEY: z
      .string()
      .trim()
      .transform((value) => (value === '' ? undefined : value))
      .optional(),
    // Part of the address we call, so only a plain model name is allowed.
    GEMINI_MODEL: z
      .string()
      .regex(/^[a-z0-9][a-z0-9.-]*$/, 'must be a model name')
      .default('gemini-3.1-flash-lite'),
    AI_SEARCHES_PER_PERSON_PER_DAY: z.coerce
      .number()
      .int()
      .min(0)
      .max(1000)
      .default(10),
    // For everyone together. Below the 500 a day Google allows the model for free (1 Jan 2027).
    AI_SEARCHES_PER_DAY: z.coerce
      .number()
      .int()
      .min(0)
      .max(100_000)
      .default(400),
    // Off only for automated tests. Production refuses to start with it off.
    RATE_LIMIT_ENABLED: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),
  })
  .superRefine((env, context) => {
    if (env.APP_ENV === 'production' && !env.RATE_LIMIT_ENABLED) {
      context.addIssue({
        code: 'custom',
        path: ['RATE_LIMIT_ENABLED'],
        message: 'cannot be turned off in production',
      });
    }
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
  if (file !== undefined) {
    process.loadEnvFile(file);
  }
  return parseEnv(process.env);
}
