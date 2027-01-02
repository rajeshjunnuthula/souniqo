import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import vercelConfig from '../../../../vercel.json';
import nextConfig from '../../next.config';
import { apiBasePath } from './api/apiPaths';

const originalApiUrl = process.env['API_URL'];
afterEach(() => {
  if (originalApiUrl === undefined) {
    delete process.env['API_URL'];
  } else {
    process.env['API_URL'] = originalApiUrl;
  }
});

async function rewrites(): Promise<{ source: string; destination: string }[]> {
  const result = await nextConfig.rewrites?.();
  if (!Array.isArray(result)) {
    throw new Error('expected a plain list of rewrites');
  }
  return result;
}

describe('the /api proxy rewrite', () => {
  it('forwards the path the browser client uses (the two settings agree)', async () => {
    const [rule] = await rewrites();
    expect(rule?.source).toBe(`${apiBasePath}/:path*`);
  });

  it('points at the API server from API_URL', async () => {
    process.env['API_URL'] = 'http://127.0.0.1:4100';
    expect((await rewrites())[0]?.destination).toBe(
      'http://127.0.0.1:4100/:path*',
    );
  });

  it('uses only the origin, so a trailing slash or path in API_URL cannot break routes', async () => {
    process.env['API_URL'] = 'http://127.0.0.1:4100/some/path/';
    expect((await rewrites())[0]?.destination).toBe(
      'http://127.0.0.1:4100/:path*',
    );
  });

  it('falls back to the local API when API_URL is not set', async () => {
    delete process.env['API_URL'];
    expect((await rewrites())[0]?.destination).toBe(
      'http://127.0.0.1:4000/:path*',
    );
  });

  it('fails loudly on a malformed API_URL', async () => {
    process.env['API_URL'] = 'not a url';
    await expect(rewrites()).rejects.toThrowError(/API_URL is not a valid URL/);
  });
});

describe('the same rule on Vercel (vercel.json)', () => {
  it('sends the path the browser client uses to the API, before the website gets the rest', () => {
    expect(vercelConfig.rewrites).toEqual([
      { source: `${apiBasePath}/(.*)`, destination: { service: 'api' } },
      { source: '/(.*)', destination: { service: 'web' } },
    ]);
  });

  it('removes that path again before the API sees it, like the local proxy', () => {
    expect(vercelConfig.services.api.rewrites).toEqual([
      { source: `${apiBasePath}/:path(.*)?`, destination: '/:path' },
    ]);
  });

  it('starts the API from a file that exists before the build (Vercel checks first)', () => {
    const { root, entrypoint } = vercelConfig.services.api;
    const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
    expect(entrypoint).not.toMatch(/^dist\//);
    expect(existsSync(path.join(repoRoot, root, entrypoint))).toBe(true);
  });

  it('never deploys on a push (the Deploy workflow does, after the checks)', () => {
    expect(vercelConfig.git.deploymentEnabled).toBe(false);
  });
});
