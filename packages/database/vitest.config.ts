import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.spec.ts'],
    globalSetup: ['./src/testing/globalSetup.ts'],
    // Tests share one database, so run files one at a time.
    fileParallelism: false,
  },
});
