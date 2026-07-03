import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, '../shared'),
      '@aivis/shared-types': path.resolve(__dirname, '../shared/types/index.ts'),
      '@aivis/shared-types/': path.resolve(__dirname, '../shared/types/'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['src/tests/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    setupFiles: ['./vitest.setup.ts'],
    env: {
      JWT_SECRET: 'vitest-test-secret-do-not-use-in-production',
      NODE_ENV: 'test',
    },
  },
});
