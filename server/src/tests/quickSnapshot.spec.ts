import { describe, it, expect, vi, beforeEach } from 'vitest';

async function loadWithEnv(env: Record<string, string | undefined>) {
    vi.resetModules();
    for (const k of Object.keys(env)) {
        // @ts-ignore
        process.env[k] = env[k];
    }
    return await import('../services/quickSnapshot/quickSnapshot.service.js');
}

describe('QuickSnapshot service smoke', () => {
    beforeEach(() => {
        vi.resetAllMocks();
    });

    it('happy path reserves and commits usage and returns snapshot', async () => {
        // set long timeout
        const svcModule = await loadWithEnv({ QUICK_SNAPSHOT_TIMEOUT_MS: '20000' });

        // mock dependencies
        const scraper = await import('../services/scraper.js');
        scraper.scrapeWebsite = vi.fn(async (url: string) => ({
            url,
            data: { title: 'Example', meta: { ogSiteName: 'Example' }, questionH2Count: 0 },
        } as any));

        const evidence = await import('../audit/evidenceLedger.js');
        evidence.extractEvidenceFromScrapedData = vi.fn((scanId: string, sd: any) => ({
            auditRunId: scanId,
            url: sd.url,
            items: [],
            contradictions: [],
            extractedAt: new Date().toISOString(),
        }));

        const queryGen = await import('../queryGenerator.js');
        queryGen.generateQueries = vi.fn(async () => ({ queries: ['what is example'] } as any));

        const citation = await import('../citationTester.js');
        citation.testMultipleQueries = vi.fn(async () => [{ query: 'what is example', results: [], tested_at: new Date().toISOString() }]);
        citation.calculateCitationSummary = vi.fn(() => ({ mention_rate: 0 } as any));

        const usage = await import('../usageLedger.js');
        usage.reserveUsage = vi.fn(async () => ({ id: 'res-1' }));
        usage.commitUsage = vi.fn(async () => ({ userId: 'u', units: 1 }));
        usage.releaseUsage = vi.fn(async () => null);

        const deep = await import('../deepAnalysisClient.js');
        deep.recordEvidenceLedger = vi.fn(async () => null);

        const cache = await import('../cacheService.js');
        cache.AnalysisCacheService = { get: vi.fn(async () => null), set: vi.fn(async () => null) } as any;

        const { runQuickSnapshot } = svcModule;

        const res = await runQuickSnapshot({ url: 'https://example.com', userId: 'u1' });

        expect(res.degraded).toBe(false);
        expect(res.scan_id).toMatch(/^scan_/);
        expect(res.traceability).toBeDefined();

        expect(usage.reserveUsage).toHaveBeenCalledTimes(1);
        expect(usage.commitUsage).toHaveBeenCalledTimes(1);
        expect(usage.releaseUsage).not.toHaveBeenCalled();
    });

    it('unsafe url returns error and does not reserve usage', async () => {
        const svcModule = await loadWithEnv({ QUICK_SNAPSHOT_TIMEOUT_MS: '20000' });
        const usage = await import('../usageLedger.js');
        usage.reserveUsage = vi.fn(async () => ({ id: 'res-x' }));

        const { runQuickSnapshot } = svcModule;

        await expect(runQuickSnapshot({ url: 'javascript:alert(1)' } as any)).rejects.toThrow('unsafe_url');
        expect(usage.reserveUsage).not.toHaveBeenCalled();
    });

    it('timeout path releases usage and returns degraded snapshot', async () => {
        // Short timeout
        const svcModule = await loadWithEnv({ QUICK_SNAPSHOT_TIMEOUT_MS: '100' });

        const scraper = await import('../services/scraper.js');
        scraper.scrapeWebsite = vi.fn(async (url: string) => ({ url, data: { title: 'Slow', meta: {}, questionH2Count: 0 } } as any));

        const evidence = await import('../audit/evidenceLedger.js');
        evidence.extractEvidenceFromScrapedData = vi.fn((scanId: string, sd: any) => ({ auditRunId: scanId, url: sd.url, items: [], contradictions: [], extractedAt: new Date().toISOString() }));

        const queryGen = await import('../queryGenerator.js');
        queryGen.generateQueries = vi.fn(async () => ({ queries: ['slow query'] } as any));

        const citation = await import('../citationTester.js');
        // delay longer than timeout
        citation.testMultipleQueries = vi.fn(() => new Promise((resolve) => setTimeout(() => resolve([{ query: 'slow', results: [], tested_at: new Date().toISOString() }]), 500)));

        const usage = await import('../usageLedger.js');
        usage.reserveUsage = vi.fn(async () => ({ id: 'res-2' }));
        usage.commitUsage = vi.fn(async () => ({ userId: 'u', units: 1 }));
        usage.releaseUsage = vi.fn(async () => null);

        const cache = await import('../cacheService.js');
        cache.AnalysisCacheService = { get: vi.fn(async () => null), set: vi.fn(async () => null) } as any;

        const { runQuickSnapshot } = svcModule;

        const res = await runQuickSnapshot({ url: 'https://slow.example', userId: 'u2' });

        expect(res.degraded).toBe(true);
        expect(usage.reserveUsage).toHaveBeenCalledTimes(1);
        expect(usage.releaseUsage).toHaveBeenCalledTimes(1);
    });
});
