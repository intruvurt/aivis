import { defineConfig } from '@playwright/test'

export default defineConfig({
    // Only match .lh.ts files — keeps Vitest and Cypress unaffected
    testMatch: '**/*.lh.ts',

    // 4 workers = ports 9222-9225, no CDP collision
    workers: 4,
    fullyParallel: true,

    // Fail fast in CI; collect all locally
    reporter: process.env.CI
        ? [['github'], ['html', { open: 'never', outputFolder: 'playwright-report' }]]
        : [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],

    // All Lighthouse audits run on Chromium (only engine that supports CDP)
    projects: [
        {
            name: 'lighthouse',
            use: { browserName: 'chromium' },
            testMatch: '**/*.lh.ts',
        },
    ],
})
