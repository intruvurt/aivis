import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: '@shared', replacement: path.resolve(__dirname, '../shared') },
      { find: '@aivis/shared-types', replacement: path.resolve(__dirname, '../shared/types/index.ts') },
      { find: '@aivis/shared-types/', replacement: path.resolve(__dirname, '../shared/types/') },
      { find: '@shared/types', replacement: path.resolve(__dirname, '../shared/types/index.ts') },
      { find: '@shared/types.js', replacement: path.resolve(__dirname, '../shared/types/index.ts') },
      { find: /^@shared\/types\/(.*)\.js$/, replacement: path.resolve(__dirname, '../shared/types/$1.ts') },
      { find: /^@shared\/types\/(.*)$/, replacement: path.resolve(__dirname, '../shared/types/$1') },
      { find: /^@shared\/(.*)$/, replacement: path.resolve(__dirname, '../shared/$1') },
    ],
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
