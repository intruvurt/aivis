/**
 * Lighthouse fixture for Playwright Test
 *
 * Each Playwright worker gets a unique CDP port (9222 + workerIndex) so
 * parallel Lighthouse audits never share a debugging endpoint. Sharing port
 * 9222 across workers causes "Target closed" errors under load.
 */
import { test as base, type TestInfo } from '@playwright/test'
import type { Config, Flags, Result } from 'lighthouse'
import lighthouse from 'lighthouse'
import { chromium, type Browser } from 'playwright'

// ── Typed audit output ────────────────────────────────────────────────────────

export interface AuditScores {
    performance: number
    accessibility: number
    bestPractices: number
    seo: number
    /** Largest Contentful Paint, ms */
    lcp: number
    /** Cumulative Layout Shift, unitless */
    cls: number
    /**
     * Interaction to Next Paint (Lighthouse 13+) or Total Blocking Time fallback.
     * INP became a first-class audit in Lighthouse 13; TBT is kept as fallback
     * for older versions installed in the same monorepo.
     */
    responsivenessMs: number
}

export interface LighthouseRunResult {
    /** Normalised 0-100 scores + Core Web Vitals */
    scores: AuditScores
    /** Raw Lighthouse Result object for custom assertions */
    lhr: Result
    /** HTML report string, attach to testInfo for the Playwright HTML reporter */
    report: string
}

// ── Desktop config preset ─────────────────────────────────────────────────────

const desktopConfig: Config = {
    extends: 'lighthouse:default',
    settings: {
        formFactor: 'desktop',
        screenEmulation: {
            mobile: false,
            width: 1350,
            height: 940,
            deviceScaleFactor: 1,
            disabled: false,
        },
        throttling: {
            cpuSlowdownMultiplier: 1,
            rttMs: 40,
            throughputKbps: 10 * 1024,
        },
    },
}

// ── Per-worker port helper ────────────────────────────────────────────────────

function workerPort(testInfo: TestInfo): number {
    // workerIndex is 0-based; base port 9222 avoids the default DevTools 9223
    return 9222 + testInfo.workerIndex
}

// ── Fixture type ──────────────────────────────────────────────────────────────

type LighthouseFixtures = {
    /**
     * Call with an absolute URL. Returns typed scores + the raw LHR.
     * Browser lifecycle is managed by the fixture, do not close it manually.
     */
    lighthouse: (url: string, config?: Config) => Promise<LighthouseRunResult>
}

// ── Fixture implementation ────────────────────────────────────────────────────

export const test = base.extend<LighthouseFixtures>({
    lighthouse: async (_, use, testInfo) => {
        const port = workerPort(testInfo)

        const browser: Browser = await chromium.launch({
            args: [
                `--remote-debugging-port=${port}`,
                '--no-sandbox',
                '--disable-setuid-sandbox',
            ],
        })

        // Playwright fixture `use`, not a React hook.
        // eslint-disable-next-line react-hooks/rules-of-hooks
        await use(async (url: string, config: Config = desktopConfig): Promise<LighthouseRunResult> => {
            const page = await browser.newPage()

            try {
                await page.goto(url, { waitUntil: 'networkidle' })
            } catch {
                // networkidle can time out on pages with long-polling, proceed anyway
            }

            const flags: Flags = {
                port,
                logLevel: 'error',
                output: ['html', 'json'],
            }

            const runnerResult = await lighthouse(url, flags, config)
            if (!runnerResult) throw new Error(`Lighthouse returned no result for ${url}`)

            await page.close()

            const lhr: Result = runnerResult.lhr
            const reports = runnerResult.report as string[]

            // Lighthouse 13+: INP is a first-class audit; fall back to TBT
            const inp = lhr.audits['interaction-to-next-paint']?.numericValue
            const tbt = lhr.audits['total-blocking-time']?.numericValue

            const scores: AuditScores = {
                performance: Math.round((lhr.categories.performance?.score ?? 0) * 100),
                accessibility: Math.round((lhr.categories.accessibility?.score ?? 0) * 100),
                bestPractices: Math.round((lhr.categories['best-practices']?.score ?? 0) * 100),
                seo: Math.round((lhr.categories.seo?.score ?? 0) * 100),
                lcp: lhr.audits['largest-contentful-paint']?.numericValue ?? 0,
                cls: lhr.audits['cumulative-layout-shift']?.numericValue ?? 0,
                responsivenessMs: inp ?? tbt ?? 0,
            }

            return {
                scores,
                lhr,
                // output array: [html, json]
                report: reports[0] ?? '',
            }
        })

        await browser.close()
    },
})

export { expect } from '@playwright/test'
