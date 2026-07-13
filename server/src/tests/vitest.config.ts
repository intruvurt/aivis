import { defineConfig } from 'vitest/config';
import path from 'path';
import { currentDir } from '../utils/runtimePaths.js';

const __dirname = currentDir(import.meta.url);

export default defineConfig({
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      'server/tests/**',  // Exclude legacy test folder
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: [
        'node_modules/',
        'dist/',
        '**/*.config.{js,ts}',
        '**/*.d.ts',
        '__tests__/',
      ],
    },
  },
  resolve: {
    alias: [
      { find: /\.css$/, replacement: './__mocks__/styleMock.ts' },
      { find: '@', replacement: path.resolve(__dirname, 'src') },
      // Map shared package imports to the local built copy so tests can run without workspace installs
      { find: '@aivis/shared-types/server', replacement: path.resolve(__dirname, '..', '..', 'shared', 'dist', 'server-index.js') },
      { find: '@aivis/shared-types', replacement: path.resolve(__dirname, '..', '..', 'shared', 'dist', 'index.js') },
      { find: /^@aivis\/shared-types\/(.*)$/, replacement: path.resolve(__dirname, '..', '..', 'shared', 'dist') + '/$1.js' },
      // Test-time Redis mock to avoid requiring a local Redis server during CI/unit runs
      { find: 'ioredis', replacement: path.resolve(__dirname, '__mocks__', 'ioredisMock.ts') },
    ],
  },
});