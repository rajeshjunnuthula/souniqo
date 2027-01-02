/**
 * Starts the API from the files `vercel build` packed, the way Vercel would, and checks that it
 * answers. A build can pass and still crash at start, for example when a file was not packed or
 * when a package uses `require()` on an ES module, which Vercel does not allow.
 *
 * Needs a finished `vercel build`, plus DATABASE_URL and REDIS_URL of a test database and Redis.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cp, mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const functionDir = path.join(
  repoRoot,
  '.vercel/output/services/api/functions/index.func',
);
const port = process.env['API_PORT'] ?? '4100';
const startTimeoutMs = 30_000;

const functionConfigSchema = z.object({
  handler: z.string(),
  filePathMap: z.record(z.string(), z.string()).default({}),
});

/** Copies only what Vercel would receive, so a file that was not packed is missing here too. */
async function unpack(targetDir: string): Promise<string> {
  const config = functionConfigSchema.parse(
    JSON.parse(
      await readFile(path.join(functionDir, '.vc-config.json'), 'utf8'),
    ),
  );
  const copyOptions = { recursive: true, verbatimSymlinks: true };
  await cp(functionDir, targetDir, copyOptions);
  for (const [packedPath, sourcePath] of Object.entries(config.filePathMap)) {
    const target = path.join(targetDir, packedPath);
    await mkdir(path.dirname(target), { recursive: true });
    await cp(path.join(repoRoot, sourcePath), target, copyOptions);
  }
  return path.join(targetDir, config.handler);
}

async function isReady(): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health/ready`);
    return response.ok;
  } catch {
    return false;
  }
}

async function startsAndAnswers(handler: string): Promise<boolean> {
  const api = spawn(process.execPath, ['--no-require-module', handler], {
    stdio: 'inherit',
    env: {
      ...process.env,
      APP_ENV: 'production',
      LOG_LEVEL: 'warn',
      API_PORT: port,
      WEB_ORIGIN: 'http://localhost:3000',
      TRUST_PROXY_HOPS: '1',
      JWT_ACCESS_SECRET: randomBytes(32).toString('hex'),
    },
  });
  try {
    const deadline = Date.now() + startTimeoutMs;
    while (Date.now() < deadline && api.exitCode === null) {
      if (await isReady()) {
        // Still our process, and not another one that was already using the port.
        return api.exitCode === null;
      }
      await sleep(250);
    }
    return false;
  } finally {
    api.kill();
  }
}

const workDir = await mkdtemp(path.join(tmpdir(), 'souniqoVercel'));
try {
  const passed = await startsAndAnswers(await unpack(workDir));
  process.stdout.write(
    passed
      ? 'The packed API starts and answers.\n'
      : 'The packed API did not start, or did not answer /health/ready.\n',
  );
  process.exitCode = passed ? 0 : 1;
} finally {
  await rm(workDir, { recursive: true, force: true });
}
