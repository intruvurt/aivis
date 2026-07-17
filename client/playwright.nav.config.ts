import { defineConfig } from '@playwright/test';

// Standalone config for the nav dropdown-overlap smoke test.
// Kept separate from playwright.config.ts (which only matches **/*.lh.ts
// lighthouse specs) so it doesn't interfere with the lighthouse project.
export default defineConfig({
  testDir: './tests',
  testMatch: 'nav-overlap.spec.ts',
  workers: 1,
  timeout: 60_000,
  reporter: [['list']],
  use: {
    baseURL: process.env.NAV_TEST_BASE_URL || 'http://localhost:3001',
    viewport: { width: 1440, height: 900 },
  },
  webServer: process.env.NAV_TEST_BASE_URL
    ? undefined
    : {
        command: 'npm.cmd run dev',
        url: 'http://localhost:3001',
        reuseExistingServer: true,
        timeout: 60_000,
      },
  projects: [
    {
      name: 'nav-overlap',
      use: { browserName: 'chromium' },
    },
  ],
});
