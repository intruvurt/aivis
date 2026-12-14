import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, '../shared'),
    },
  },
  test: {
    globals: true,
    environment: 'happy-dom',
    setupFiles: [path.resolve(__dirname, '__tests__/vitest.setup.ts')],
    clearMocks: true,
    restoreMocks: true,
    mockReset: true,
    // tests/ holds Playwright specs and fixtures; they run under Playwright, not vitest.
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.{idea,git,cache,output,temp}/**',
      'tests/**',
    ],
    // Pool + timeout tuning for build-pipeline stability.
    // Isolated runs pass in ~18s; pipeline runs were timing out at 60s
    // due to vitest worker lifecycle/resource contention after heavy
    // build workload. singleFork eliminates worker coordination overhead.
    pool: 'forks',
    poolOptions: {
      forks: {
        singleFork: true,
      },
    },
    testTimeout: 120000,
    hookTimeout: 60000,
  },
});
