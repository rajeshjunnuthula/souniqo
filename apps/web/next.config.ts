import path from 'node:path';
import { loadEnvConfig } from '@next/env';
import type { NextConfig } from 'next';

// One shared `.env` at the repository root (apps/web is the working directory).
const repoRoot = path.resolve(process.cwd(), '../..');
loadEnvConfig(repoRoot);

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
};

export default nextConfig;
