import { randomUUID } from 'crypto';
import { sanitizeInput } from '../../utils/sanitize.js';
import { isSafeExternalUrl } from '../../middleware/securityMiddleware.js';
import { AnalysisCacheService } from '../cacheService.js';
import { reserveUsage, commitUsage, releaseUsage } from '../usageLedger.js';
import { scrapeWebsite } from '../scraper.js';
import { extractEvidenceFromScrapedData } from '../audit/evidenceLedger.js';
import { computeScore, evaluateRules } from '../audit/ruleEngine.js';
import { generateQueries } from '../queryGenerator.js';
import { testMultipleQueries, calculateCitationSummary } from '../citationTester.js';
import { computeGapDiagnostic } from '../audit/gapDiagnostic.js';
import { mapCitationSummaryToProviders, buildEmptySnapshot } from './quickSnapshot.mapper.js';
import type { QuickSnapshotRequest, QuickSnapshotResult } from './quickSnapshot.types.js';
import { recordEvidenceLedger } from '../deepAnalysisClient.js';

const TIMEOUT_MS = Number(process.env.QUICK_SNAPSHOT_TIMEOUT_MS || 55_000);

function timeout(ms: number) {
    return new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms));
}

export async function runQuickSnapshot(input: QuickSnapshotRequest): Promise<QuickSnapshotResult> {
    const urlRaw = sanitizeInput(input.url, 2000);
    if (!isSafeExternalUrl(urlRaw)) throw new Error('unsafe_url');

    const scanId = `scan_${randomUUID()}`;

    // Check cache first
    const cacheKey = `${urlRaw}::tier:observer`;
    const cached = await AnalysisCacheService.get(cacheKey);
    if (cached) {
        return { ...(cached as any), scan_id: scanId, degraded: false } as QuickSnapshotResult;
    }

    // Reserve usage
    let reservation: any = null;
    try {
        reservation = await reserveUsage({
            userId: input.userId || '00000000-0000-0000-0000-000000000000',
            requestId: scanId,
            feature: 'quick_snapshot',
            units: 1,
        });
    } catch (err) {
        console.error('[quickSnapshot] reserveUsage failed', err instanceof Error ? err.message : err);
    }

    const pipeline = (async (): Promise<QuickSnapshotResult> => {
        const scrapeResult = await scrapeWebsite(urlRaw);
        const evidenceLedger = extractEvidenceFromScrapedData(scanId, scrapeResult);

        // record evidence ledger to deep analysis service (best-effort)
        try {
            const entries = evidenceLedger.items.map((it) => ({ evidence_id: it.evidence_id, key: it.key, status: it.status, value: it.value }));
            await recordEvidenceLedger({ audit_id: scanId, url: urlRaw, evidence_entries: entries }).catch(() => null);
        } catch (e) {
            // swallow
        }

        // generate small query pack
        const gen = await generateQueries(urlRaw, { title: scrapeResult.data.title, description: scrapeResult.data.meta?.description, faqCount: scrapeResult.data.questionH2Count, contentHighlights: [] }, 5, process.env.OPENROUTER_API_KEY || '', input.userId || undefined).catch(() => null);
        const queries = (gen && gen.queries && gen.queries.length > 0) ? gen.queries.slice(0, 5) : [`what is ${scrapeResult.data.title || 'this site'}`];

        const platforms = ['chatgpt', 'claude', 'perplexity'];
        const brandName = String((scrapeResult.data.meta as any)?.ogSiteName || scrapeResult.data.meta?.ogTitle || scrapeResult.data.title || '');
        const citationResults = await testMultipleQueries(queries, brandName, urlRaw, platforms as any, gen?.competitorPages || [], process.env.OPENROUTER_API_KEY || '', undefined, { brandName }, []);

        const providers = mapCitationSummaryToProviders(citationResults);
        const platformScores = calculateCitationSummary(citationResults as any);

        const ruleResults = evaluateRules(evidenceLedger.items, evidenceLedger.contradictions.length);
        const structural = computeScore(
            ruleResults,
            evidenceLedger.items,
            evidenceLedger.contradictions.length,
        ).structural_score;

        const citationCoverage = (platformScores && platformScores.mention_rate) ? Math.round(platformScores.mention_rate) : null;
        const gap = computeGapDiagnostic({ structural_score: structural, citation_coverage: citationCoverage, citation_basis: citationCoverage ? 'measured' : 'unavailable', evidence: evidenceLedger.items, ruleResults: [] });

        // commit usage
        if (reservation && reservation.id) {
            try { await commitUsage(reservation.id); } catch { /* best-effort */ }
        }

        const snapshot: QuickSnapshotResult = {
            scan_id: scanId,
            degraded: false,
            aiCitationScore: gap.structural_score - (gap.gap_points ?? 0),
            providers,
            topBlockers: gap.causes.map(c => c.label),
            missingStages: [],
            traceability: { ledgerRows: evidenceLedger.items.map(i => i.evidence_id) },
        };

        // cache result
        await AnalysisCacheService.set(cacheKey, { ...snapshot, analyzed_at: new Date().toISOString() }).catch(() => null);

        return snapshot;
    })();

    try {
        const res = await Promise.race([pipeline, timeout(TIMEOUT_MS)]) as QuickSnapshotResult;
        return res;
    } catch (err: any) {
        console.warn('[quickSnapshot] pipeline timeout or error', err?.message || err);
        if (reservation && reservation.id) {
            try { await releaseUsage(reservation.id, { reason: 'timeout_or_error' }); } catch { }
        }
        return buildEmptySnapshot(scanId);
    }
}

export default {};
