import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { currentDir } from './utils/runtimePaths.js';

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
      { find: '@aivis/shared-types', replacement: path.resolve(__dirname, '../../shared/src/index.js') },
      { find: '@aivis/shared-types/server', replacement: path.resolve(__dirname, '../../shared/src/server-index.js') },
      { find: /^@aivis\/shared-types\/(.*)$/, replacement: path.resolve(__dirname, '../../shared/src/$1.js') },
      { find: /^@aivis\/(.*)$/, replacement: path.resolve(__dirname, '../../shared/$1') },
    ],
  },
});