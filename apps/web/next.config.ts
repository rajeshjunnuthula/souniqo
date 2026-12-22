import path from 'node:path';
import { loadEnvConfig } from '@next/env';
import type { NextConfig } from 'next';

// One shared `.env` at the repository root (apps/web is the working directory).
const repoRoot = path.resolve(process.cwd(), '../..');
loadEnvConfig(repoRoot);

// Where the browser reaches the API. Must match `apiBasePath` in src/lib/api/apiPaths.ts
// (a test checks that the two agree).
const apiBasePath = '/api';
const defaultApiUrl = 'http://127.0.0.1:4000';

/** The API server's origin, from API_URL, checked so a typo fails loudly at startup. */
function apiOrigin(): string {
  const configured = process.env['API_URL'] ?? defaultApiUrl;
  try {
    return new URL(configured).origin;
  } catch {
    throw new Error(`API_URL is not a valid URL: ${configured}`);
  }
}

const nextConfig: NextConfig = {
  turbopack: {
    // Lets Next find workspace packages hoisted at the repository root.
    root: repoRoot,
    // Tailwind v4 is required by HeroUI; this is Next's documented Turbopack integration.
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
      },
    },
  },
  // The browser only ever talks to the website's own address; this forwards /api/* to the
  // API server. That keeps the login cookies first-party (no cross-site cookie problems).
  async rewrites() {
    return [
      { source: `${apiBasePath}/:path*`, destination: `${apiOrigin()}/:path*` },
    ];
  },
};

export default nextConfig;
