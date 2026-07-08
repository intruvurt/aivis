/**
 * Lighthouse audits for AiVIS Cite Ledger production pages
 *
 * Each test runs in a separate Playwright worker with a unique CDP port
 * (9222 + workerIndex) so there are no "Target closed" collisions under
 * fullyParallel execution.
 *
 * Thresholds reflect the forensic, evidence-quality brand promise:
 *   - Performance ≥ 80   (fast enough not to hurt AI crawler patience)
 *   - Accessibility ≥ 90 (assistive-tech + AI structured-content readers)
 *   - Best Practices ≥ 90
 *   - SEO ≥ 90           (canonical signals for AI answer-engine indexing)
 */
import { expect, test } from '../fixtures/lighthouse.js'

const BASE = 'https://aivis.biz'

const THRESHOLDS = {
    performance: 80,
    accessibility: 90,
    bestPractices: 90,
    seo: 90,
} as const

// Pages that carry citation-critical schema or content depth
const PAGES = [
    { path: '/', label: 'homepage' },
    { path: '/pricing', label: 'pricing' },
    { path: '/methodology', label: 'methodology' },
    { path: '/triple-check-methodology', label: 'triple-check-methodology' },
    { path: '/guide', label: 'guide' },
    { path: '/faq', label: 'faq' },
    { path: '/tools/schema-validator', label: 'schema-validator' },
] as const

for (const { path, label } of PAGES) {
    test(`audit: ${label}`, async ({ lighthouse }, testInfo) => {
        const url = `${BASE}${path}`
        const result = await lighthouse(url)

        // Attach reports to the Playwright HTML reporter for visual inspection
        await testInfo.attach(`${label}.lighthouse.html`, {
            body: result.report,
            contentType: 'text/html',
        })
        await testInfo.attach(`${label}.lighthouse.json`, {
            body: JSON.stringify(result.lhr, null, 2),
            contentType: 'application/json',
        })

        const { scores } = result

        // Log CWVs so CI output shows numbers even on pass
        console.log(
            `[lighthouse] ${label}  perf=${scores.performance}  a11y=${scores.accessibility}` +
            `  bp=${scores.bestPractices}  seo=${scores.seo}` +
            `  LCP=${Math.round(scores.lcp)}ms  CLS=${scores.cls.toFixed(3)}` +
            `  INP/TBT=${Math.round(scores.responsivenessMs)}ms`,
        )

        expect(scores.performance, `${label}: performance`).toBeGreaterThanOrEqual(
            THRESHOLDS.performance,
        )
        expect(scores.accessibility, `${label}: accessibility`).toBeGreaterThanOrEqual(
            THRESHOLDS.accessibility,
        )
        expect(scores.bestPractices, `${label}: best-practices`).toBeGreaterThanOrEqual(
            THRESHOLDS.bestPractices,
        )
        expect(scores.seo, `${label}: seo`).toBeGreaterThanOrEqual(THRESHOLDS.seo)
    })
}
