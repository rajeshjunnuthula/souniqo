import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    root: './',
    include: ['test/**/*.spec.ts'],
    // Creates the souniqotest database if needed and applies the migrations to it.
    globalSetup: ['./test/support/globalSetup.ts'],
    // Test files share one database, so run them one at a time.
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
