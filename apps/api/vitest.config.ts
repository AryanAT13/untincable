import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    fileParallelism: false,
    // Generous because the database is remote; a slow Neon round trip should not
    // read as a failing assertion.
    hookTimeout: 60_000,
    testTimeout: 60_000,
  },
});
