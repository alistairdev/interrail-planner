import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    conditions: ['source'],
  },
  test: {
    name: 'routing',
    include: ['src/**/*.test.ts'],
    passWithNoTests: true,
  },
});
