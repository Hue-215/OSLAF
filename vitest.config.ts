import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/build/**/*.test.ts'],
    pool: 'forks',
    testTimeout: 180_000,
    hookTimeout: 600_000,
  },
});
