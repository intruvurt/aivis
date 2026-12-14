import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: '@shared', replacement: path.resolve(__dirname, '../shared') },
      // Prefer the built runtime surface for imports during tests
      { find: '@aivis/shared-types/server', replacement: path.resolve(__dirname, '..', 'shared', 'dist', 'server-index.js') },
      { find: /^@aivis\/shared-types$/, replacement: path.resolve(__dirname, '..', 'shared', 'dist', 'index.js') },
      { find: /^@aivis\/shared-types\/(.*)$/, replacement: path.resolve(__dirname, '..', 'shared', 'dist') + '/$1.js' },
      // Use the test Redis mock to avoid requiring a running Redis instance
      { find: 'ioredis', replacement: path.resolve(__dirname, 'src', 'tests', '__mocks__', 'ioredisMock.ts') },
      // Fallbacks to source for type-only imports
      { find: '@aivis/shared-types/types', replacement: path.resolve(__dirname, '../shared/types') },
      { find: /^@shared\/(.*)$/, replacement: path.resolve(__dirname, '../shared/$1') },
    ],
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['src/tests/**/*.test.ts', 'src/workers/__tests__/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    setupFiles: ['./vitest.setup.ts'],
    env: {
      JWT_SECRET: 'vitest-test-secret-do-not-use-in-production',
      NODE_ENV: 'test',
      // Explicitly enable x-test-tier only inside Vitest. Production and
      // preview environments never receive this override.
      ALLOW_TEST_TIER_OVERRIDE: 'true',
    },
  },
});
