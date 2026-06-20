import { defineConfig } from 'vitest/config';

// Default config: the unit suite only. It is pure, has no database or network
// dependency, and must always be green. The integration suite has its own
// config (vitest.integration.config.ts) so it can own the Postgres lifecycle.
export default defineConfig({
  test: {
    globals: false,
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
  },
});
