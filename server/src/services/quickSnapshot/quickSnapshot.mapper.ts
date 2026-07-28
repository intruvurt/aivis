import type { QuickSnapshotResult, ProviderSummary } from './quickSnapshot.types.js';
import { calculateCitationSummary } from '../citationTester.js';

export function mapCitationSummaryToProviders(results: any[]): ProviderSummary[] {
    // results: CitationTestResult[]
    const providers: Record<string, ProviderSummary> = {};
    for (const r of results) {
        for (const res of r.results || []) {
            const platform = res.platform || res.model || 'unknown';
            if (!providers[platform]) providers[platform] = { name: platform, cited: false, count: 0, signals_detected: [] };
            if (res.mentioned) {
                providers[platform].cited = true;
                providers[platform].count = (providers[platform].count || 0) + 1;
            }
            // gather simple signals from excerpt heuristics
            if (res.excerpt && /faq|question|how to|what is|compare|vs\b/i.test(res.excerpt)) {
                providers[platform].signals_detected!.push('faq_or_question');
            }
        }
    }
    return Object.values(providers);
}

export function buildEmptySnapshot(scanId: string): QuickSnapshotResult {
    return {
        scan_id: scanId,
        degraded: true,
        aiCitationScore: 0,
        providers: [],
        topBlockers: [],
        missingStages: [],
        traceability: { ledgerRows: [] },
    };
}

export default {};
