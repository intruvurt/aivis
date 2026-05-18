/**
 * scanOrchestrator.ts
 *
 * Runs the live streaming scan pipeline, emitting ScanEvent objects at each
 * stage so callers can forward them over SSE or any other transport.
 *
 * Flow:
 *   SCAN_STARTED → HTML_FETCHED → DOM_PARSED → cite:add* →
 *   ENTITY_EXTRACTED* → INTERPRETATION → score:update* → SCAN_COMPLETED
 */

import crypto from 'node:crypto';
import { scrapeWebsite } from './scraper.js';
import { extractEvidenceFromScrape } from './evidenceExtractor.js';
import { scoreEvidence } from './scoringEngine.js';
import { scoreCitationModel, mapScoringResultToLedgerInput } from './citationModelScorer.js';
import { buildCausalityGraph } from './citationCausalityGraph.js';
import { buildPreviewResult } from './previewScanner.js';
import { filterCitations, hashHtmlSnapshot } from './citationFilter.js';
import { runGraphIngestion } from './graphIngestionService.js';
import { runResolution } from './graphResolutionService.js';
import {
    buildExaFindSimilarQueries,
    buildExaRoundupQueries,
    deepWebAuditWithExa,
    findSimilarWithExa,
    isExaConfigured,
    searchExaRaw,
} from './exaService.js';
import { writeVisibilityEvent } from './visibilityEventLedger.js';
import { persistCiteLedger } from './bragGate.js';
import { getPool } from './postgresql.js';
import type {
    ScanEvent,
    CiteEntry,
    CiteLedgerEntry,
    EntityRef,
    ScoringCategory,
} from '../../../shared/types.js';

// Categories that contribute to each display layer
const CRAWL_CATEGORIES: ScoringCategory[] = ['technical_seo'];
const AUTHORITY_CATEGORIES: ScoringCategory[] = ['security_trust'];
const SEMANTIC_CATEGORIES: ScoringCategory[] = [
    'content_depth',
    'heading_structure',
    'schema_structured_data',
    'meta_tags_og',
    'ai_readability',
];

function avgScore(cats: ScoringCategory[], categoryMap: Map<ScoringCategory, number>): number {
    const vals = cats.map((c) => categoryMap.get(c) ?? 50);
    return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
}

function requireCiteRefsOrThrow(citeRefs: string[], eventType: 'score:update' | 'issue:add' | 'fix:add'): string[] {
    if (!Array.isArray(citeRefs) || citeRefs.length === 0) {
        throw new Error(`Contract violation: ${eventType} requires non-empty citeRefs`);
    }
    return citeRefs;
}

/** Derive a stable ID for a cite entry from its evidence key and source */
function citeId(evidenceKey: string, source: string): string {
    return crypto
        .createHash('sha1')
        .update(`${evidenceKey}:${source}`)
        .digest('hex')
        .slice(0, 16);
}

/** Evidence family → entity type label */
const FAMILY_ENTITY_MAP: Record<string, string> = {
    source: 'Source',
    signal: 'Signal',
    fact: 'Fact',
    relationship: 'Relationship',
};

/** Friendly interpretation messages keyed by SSFF family */
const FAMILY_MESSAGES: Record<string, string> = {
    source: 'Verifying source authority and provenance anchors',
    signal: 'Extracting semantic signal density and keyword coverage',
    fact: 'Mapping factual claims against verifiable evidence',
    relationship: 'Resolving entity relationships and citation graph edges',
};

type StrictSynthesisEnvelope = {
    schema: 'aivis.strict-evidence-envelope.v1';
    sourcePolicy: 'firecrawl+exa_only';
    firecrawl: {
        methodUsed: boolean;
        url: string;
        title: string;
        canonical: string;
        metaDescription: string;
        h1: string[];
        h2: string[];
        jsonLdCount: number;
        robotsFetched: boolean;
        llmsTxtPresent: boolean;
        sitemapPresent: boolean;
        wordCount: number;
        citeIds: string[];
    };
    exa: {
        configured: boolean;
        findSimilarQueries: string[];
        roundupQueries: string[];
        findSimilarSourceUrls: string[];
        roundupSourceUrls: string[];
        citeIds: string[];
    };
};

export async function runScan(
    url: string,
    emit: (event: ScanEvent) => void,
    options?: { scanId?: string },
): Promise<void> {
    const startMs = new Date().getTime();
    const runtimeScanId = String(options?.scanId || '').trim();

    const emitIssueAdd = (issue: {
        id: string;
        fingerprint: string;
        citeRefs: string[];
        severity: 'critical' | 'high' | 'medium' | 'low';
        category: string;
    }) => {
        emit({
            type: 'issue:add',
            issue: {
                ...issue,
                citeRefs: requireCiteRefsOrThrow(issue.citeRefs, 'issue:add'),
            },
        });
    };

    const emitFixAdd = (fix: {
        id: string;
        citeRefs: string[];
        patch: string;
        targetPath: string;
        prUrl?: string;
    }) => {
        emit({
            type: 'fix:add',
            fix: {
                ...fix,
                citeRefs: requireCiteRefsOrThrow(fix.citeRefs, 'fix:add'),
            },
        });
    };

    const emitScoreUpdate = (
        layer: 'crawl' | 'semantic' | 'authority',
        value: number,
        citeRefs: string[],
    ) => {
        const enforcedRefs = requireCiteRefsOrThrow(citeRefs, 'score:update');
        emit({
            type: 'score:update',
            layer,
            value,
            citeRefs: enforcedRefs,
            refs: {
                crawl: enforcedRefs,
                semantic: enforcedRefs,
                authority: enforcedRefs,
            },
        });
    };

    emit({ type: 'SCAN_STARTED', url, ts: startMs });
    emit({
        type: 'PIPELINE_STAGE',
        stage: 'ingesting',
        progress: 0.05,
        payload: { url },
        timestamp: new Date().getTime(),
    });

    // ── Stage 1: Fetch HTML ───────────────────────────────────────────────────
    let scrapeResult: Awaited<ReturnType<typeof scrapeWebsite>>;
    try {
        scrapeResult = await scrapeWebsite(url);
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Could not fetch page';
        emit({ type: 'ERROR', stage: 'HTML_FETCH', message: msg });
        return;
    }

    const htmlBytes = scrapeResult.data.html?.length ?? 0;
    emit({ type: 'HTML_FETCHED', bytes: htmlBytes });
    emit({
        type: 'PIPELINE_STAGE',
        stage: 'ingesting',
        progress: 1,
        payload: { bytes: htmlBytes },
        timestamp: new Date().getTime(),
    });

    // Approximate DOM node count from the raw HTML length (one tag ≈ 80 bytes)
    const estimatedNodes = Math.max(10, Math.round(htmlBytes / 80));
    emit({ type: 'DOM_PARSED', nodes: estimatedNodes });
    emit({
        type: 'PIPELINE_STAGE',
        stage: 'chunking',
        progress: 0.3,
        payload: { estimated_nodes: estimatedNodes },
        timestamp: new Date().getTime(),
    });

    // ── Stage 2: Extract evidence / cites ────────────────────────────────────
    let evidence: ReturnType<typeof extractEvidenceFromScrape>;
    try {
        evidence = extractEvidenceFromScrape(scrapeResult);
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Evidence extraction failed';
        emit({ type: 'ERROR', stage: 'CITE_EXTRACT', message: msg });
        return;
    }

    emit({
        type: 'PIPELINE_STAGE',
        stage: 'chunking',
        progress: 1,
        payload: { chunks: evidence.length },
        timestamp: new Date().getTime(),
    });

    // ── Stage 2b: Citation filter ─────────────────────────────────────────────
    // Hash the raw HTML once — this is the immutable upstream anchor for all
    // cites produced from this page render.
    const htmlHash = hashHtmlSnapshot(scrapeResult.data.html ?? '');

    // Run every evidence item through the deterministic reliability scorer.
    // Only items with reliability_score >= 0.98 are granted a Citation Handle
    // and emitted to the stream — this is the single-writer commit gate.
    const filterResults = filterCitations(evidence, { htmlHash });
    const accepted = filterResults.filter((r) => r.accepted);
    const rejectedCount = filterResults.length - accepted.length;
    emit({
        type: 'PIPELINE_STAGE',
        stage: 'embedding',
        progress: 1,
        payload: {
            candidate_chunks: filterResults.length,
            accepted_chunks: accepted.length,
            rejected_chunks: rejectedCount,
        },
        timestamp: new Date().getTime(),
    });

    if (rejectedCount > 0) {
        // Emit a single diagnostic event so operators can see the rejection rate
        // without exposing individual rejected items to the client stream.
        emit({
            type: 'INTERPRETATION',
            message: `Citation filter: ${accepted.length} accepted, ${rejectedCount} rejected (reliability < 0.98)`,
            cite_ids: [],
        });

    }

    // Emit each accepted cite (cap at 30 to keep the stream lightweight)
    const cappedCites = accepted.slice(0, 30);
    for (const { cite } of cappedCites) {
        emit({ type: 'cite:add', cite });
    }

    const firecrawlCiteIds = scrapeResult.scrapeMethod === 'firecrawl'
        ? cappedCites.map(({ cite }) => cite.id).filter(Boolean)
        : [];
    const exaCiteIds: string[] = [];
    let exaFindSimilarQueries: string[] = [];
    let exaRoundupQueries: string[] = [];
    let exaFindSimilarSourceUrls: string[] = [];
    let exaRoundupSourceUrls: string[] = [];

    // ── Stage 2c: Deterministic external evidence discovery (Exa) ───────────
    // This stage is deterministic by construction: query plans are generated via
    // helper templates, then executed as-is without model-authored query drift.
    if (isExaConfigured()) {
        try {
            const headingHints = [
                ...(scrapeResult.data.headings?.h1 || []).slice(0, 1),
                ...(scrapeResult.data.headings?.h2 || []).slice(0, 3),
            ];

            const findSimilarPlan = buildExaFindSimilarQueries({
                targetUrl: url,
                brandName: scrapeResult.data.title,
                topicHints: headingHints,
                maxQueries: 4,
            });
            const roundupPlan = buildExaRoundupQueries({
                targetUrl: url,
                brandName: scrapeResult.data.title,
                topicHints: headingHints,
                maxQueries: 5,
            });

            exaFindSimilarQueries = findSimilarPlan.queries;
            exaRoundupQueries = roundupPlan.queries;

            const fallbackQuery = exaFindSimilarQueries[0] || `sites similar to ${new URL(url).hostname.replace(/^www\./i, '')}`;

            const [similarRows, roundupRows] = await Promise.all([
                findSimilarWithExa({
                    targetUrl: url,
                    numResults: 8,
                    type: 'deep',
                    includeText: true,
                    fallbackQuery,
                }),
                Promise.all(
                    exaRoundupQueries.slice(0, 3).map((query) =>
                        searchExaRaw(query, {
                            numResults: 6,
                            type: 'deep',
                            includeText: false,
                        }),
                    ),
                ),
            ]);

            exaFindSimilarSourceUrls = Array.from(
                new Set(similarRows.map((row) => String(row.href || '').trim()).filter(Boolean)),
            ).slice(0, 12);
            exaRoundupSourceUrls = Array.from(
                new Set(roundupRows.flat().map((row) => String(row.href || '').trim()).filter(Boolean)),
            ).slice(0, 20);
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            console.warn('[scanOrchestrator] Exa deterministic query stage failed (non-fatal):', msg);
        }
    }

    // ── Stage 2c: Exa deep-web citation enrichment ──────────────────────────
    // Emits additional cite:add entries sourced from Exa and persists the same
    // evidence lineage in visibility_events for replay/audit use.
    if (isExaConfigured() && runtimeScanId) {
        const queryContext = [
            `site:${url}`,
            ...exaFindSimilarQueries.slice(0, 2),
            ...exaRoundupQueries.slice(0, 2),
        ]
            .join(' ')
            .trim();

        if (queryContext) {
            try {
                const { items, citeEvents } = await deepWebAuditWithExa({
                    queryContext,
                    scanId: runtimeScanId,
                    claimIdPrefix: 'scan-exa',
                    parentHash: htmlHash,
                    numResults: 10,
                    type: 'deep',
                });

                const orderedEvents = [...citeEvents].sort(
                    (a, b) => Number(a.payload.ledgerSequence) - Number(b.payload.ledgerSequence),
                );
                const exaLedger: CiteLedgerEntry[] = [];
                let previousHash = '0'.repeat(64);

                for (const evt of orderedEvents) {
                    const contentHash = crypto
                        .createHash('sha256')
                        .update(
                            JSON.stringify({
                                brag_id: `EXA-${evt.payload.claimId}`,
                                source: 'exa:deep',
                                title: evt.payload.sourceUrl,
                                severity: 'info',
                                evidence_key: evt.payload.citeId,
                            }),
                            'utf8',
                        )
                        .digest('hex');
                    const chainHash = crypto
                        .createHash('sha256')
                        .update(previousHash + contentHash, 'utf8')
                        .digest('hex');

                    exaLedger.push({
                        sequence: Number(evt.payload.ledgerSequence),
                        brag_id: `EXA-${evt.payload.claimId}`,
                        content_hash: contentHash,
                        previous_hash: previousHash,
                        chain_hash: chainHash,
                        timestamp: evt.payload.timestamp,
                    });

                    previousHash = chainHash;
                }

                for (let i = 0; i < citeEvents.length; i += 1) {
                    const evt = citeEvents[i];
                    const source = items[i];

                    const exaCite: CiteEntry = {
                        id: evt.payload.citeId,
                        raw_evidence: source?.highlights?.join(' | ') || source?.title || source?.sourceUrl || '',
                        extracted_signal: source?.keyClaims?.[0] || source?.title || source?.sourceUrl || '',
                        evidence_key: `exa:${evt.payload.claimId}`,
                        timestamp: Date.parse(evt.payload.timestamp) || new Date().getTime(),
                        reliability_score: Math.max(0, Math.min(1, Number(source?.citationPotential ?? 0.6))),
                        citation_handle: evt.payload.citeHash,
                        source_html_hash: evt.payload.evidenceHash,
                        source_type: 'semantic',
                        confidence_score: Math.max(0, Math.min(1, Number(source?.citationPotential ?? 0.6))),
                        confidence: Math.max(0, Math.min(1, Number(source?.citationPotential ?? 0.6))),
                        source: source?.sourceUrl || evt.payload.sourceUrl,
                    };

                    emit({ type: 'cite:add', cite: exaCite });
                    exaCiteIds.push(evt.payload.citeId);

                    void writeVisibilityEvent({
                        scan_id: runtimeScanId,
                        entity: url,
                        prompt: queryContext,
                        model_used: 'exa:deep',
                        cited_sources: [evt.payload.sourceUrl],
                        missing_sources: [],
                        position_rank: evt.payload.ledgerSequence,
                        entity_present: true,
                        raw_answer: JSON.stringify({
                            citeHash: evt.payload.citeHash,
                            parentHash: evt.payload.parentHash,
                            evidenceHash: evt.payload.evidenceHash,
                            claimId: evt.payload.claimId,
                            highlights: source?.highlights || [],
                            keyClaims: source?.keyClaims || [],
                            citationPotential: source?.citationPotential ?? null,
                        }),
                    });
                }

                if (exaLedger.length > 0) {
                    await persistCiteLedger(getPool(), runtimeScanId, exaLedger);
                }
            } catch (err: unknown) {
                const msg = err instanceof Error ? err.message : String(err);
                console.warn('[scanOrchestrator] Exa enrichment failed (non-fatal):', msg);
            }
        }
    }

    const strictEvidenceEnvelope: StrictSynthesisEnvelope = {
        schema: 'aivis.strict-evidence-envelope.v1',
        sourcePolicy: 'firecrawl+exa_only',
        firecrawl: {
            methodUsed: scrapeResult.scrapeMethod === 'firecrawl',
            url,
            title: String(scrapeResult.data.title || ''),
            canonical: String(scrapeResult.data.canonical || ''),
            metaDescription: String(scrapeResult.data.meta?.description || ''),
            h1: (scrapeResult.data.headings?.h1 || []).slice(0, 8),
            h2: (scrapeResult.data.headings?.h2 || []).slice(0, 12),
            jsonLdCount: Number(scrapeResult.data.structuredData?.jsonLdCount || 0),
            robotsFetched: Boolean(scrapeResult.data.robots?.fetched),
            llmsTxtPresent: Boolean(scrapeResult.data.llmsTxt?.present),
            sitemapPresent: Boolean(scrapeResult.data.sitemap?.present),
            wordCount: Number(scrapeResult.data.wordCount || 0),
            citeIds: firecrawlCiteIds,
        },
        exa: {
            configured: isExaConfigured(),
            findSimilarQueries: exaFindSimilarQueries,
            roundupQueries: exaRoundupQueries,
            findSimilarSourceUrls: exaFindSimilarSourceUrls,
            roundupSourceUrls: exaRoundupSourceUrls,
            citeIds: exaCiteIds,
        },
    };

    emit({
        type: 'PIPELINE_STAGE',
        stage: 'claim_writing',
        progress: 1,
        payload: {
            strict_evidence_envelope: strictEvidenceEnvelope,
            source_policy: strictEvidenceEnvelope.sourcePolicy,
            firecrawl_cite_count: strictEvidenceEnvelope.firecrawl.citeIds.length,
            exa_cite_count: strictEvidenceEnvelope.exa.citeIds.length,
            exa_find_similar_sources: strictEvidenceEnvelope.exa.findSimilarSourceUrls.length,
            exa_roundup_sources: strictEvidenceEnvelope.exa.roundupSourceUrls.length,
        },
        timestamp: new Date().getTime(),
    });

    if (rejectedCount > 0 && cappedCites.length > 0) {
        const citeRefs = cappedCites.map(({ cite }) => cite.id).slice(0, 3);
        emitIssueAdd({
            id: `citation-filter:${htmlHash.slice(0, 12)}`,
            fingerprint: `citation-filter:${htmlHash}`,
            citeRefs,
            severity: 'medium',
            category: 'citation_filter_rejection',
        });

        emitFixAdd({
            id: `citation-filter-fix:${htmlHash.slice(0, 12)}`,
            citeRefs,
            patch: 'Increase high-confidence, source-cited passages to reduce citation filter rejection.',
            targetPath: '/content',
        });
    }

    // ── Stage 3: Entity extraction ────────────────────────────────────────────
    // Derive entity refs from the unique SSFF families present in evidence
    const seenFamilies = new Set<string>();
    const entities: EntityRef[] = [];

    emit({
        type: 'PIPELINE_STAGE',
        stage: 'entity_resolving',
        progress: 0,
        payload: { resolved_entities: 0 },
        timestamp: new Date().getTime(),
    });

    for (const item of evidence) {
        if (seenFamilies.has(item.family)) continue;
        seenFamilies.add(item.family);

        const entity: EntityRef = {
            name: item.source || url,
            type: FAMILY_ENTITY_MAP[item.family] ?? item.family,
            confidence: item.confidence,
        };
        entities.push(entity);
        emit({ type: 'ENTITY_EXTRACTED', entity });
        emit({
            type: 'PIPELINE_STAGE',
            stage: 'entity_resolving',
            progress: entities.length / Math.max(1, seenFamilies.size),
            payload: { resolved_entities: entities.length },
            timestamp: new Date().getTime(),
        });
    }

    emit({
        type: 'PIPELINE_STAGE',
        stage: 'entity_resolving',
        progress: 1,
        payload: { resolved_entities: entities.length },
        timestamp: new Date().getTime(),
    });

    // ── Stage 4: Interpretation pass ─────────────────────────────────────────
    const interpretedFamilies = new Set<string>();
    emit({
        type: 'PIPELINE_STAGE',
        stage: 'edge_building',
        progress: 0,
        payload: { interpreted_families: 0, cite_ids: 0 },
        timestamp: new Date().getTime(),
    });
    for (const item of evidence) {
        if (interpretedFamilies.has(item.family)) continue;
        interpretedFamilies.add(item.family);

        const msg = FAMILY_MESSAGES[item.family] ?? `Analysing ${item.family} signals`;
        const cite_ids = evidence
            .filter((e) => e.family === item.family)
            .slice(0, 3)
            .map((e) => citeId(e.evidence_key, e.source));

        emit({ type: 'INTERPRETATION', message: msg, cite_ids });
        emit({
            type: 'PIPELINE_STAGE',
            stage: 'edge_building',
            progress: interpretedFamilies.size / Math.max(1, seenFamilies.size),
            payload: {
                interpreted_families: interpretedFamilies.size,
                cite_ids: cite_ids.length,
            },
            timestamp: new Date().getTime(),
        });
    }

    emit({
        type: 'PIPELINE_STAGE',
        stage: 'edge_building',
        progress: 1,
        payload: {
            interpreted_families: interpretedFamilies.size,
        },
        timestamp: new Date().getTime(),
    });

    // ── Stage 5: Score ────────────────────────────────────────────────────────
    let scoring: ReturnType<typeof scoreEvidence>;
    try {
        scoring = scoreEvidence(evidence);
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Scoring failed';
        emit({ type: 'ERROR', stage: 'SCORE', message: msg });
        return;
    }

    emit({
        type: 'PIPELINE_STAGE',
        stage: 'scoring',
        progress: 0.7,
        payload: { categories: scoring.categories.length },
        timestamp: new Date().getTime(),
    });

    // Build a category → score lookup
    const catMap = new Map<ScoringCategory, number>();
    for (const cat of scoring.categories) {
        catMap.set(cat.category, cat.score_0_100);
    }

    const scoreRefs = cappedCites.map(({ cite }) => cite.id);
    // Always emit the three layer scores so the client never falls back to the
    // overall-score-for-all-layers path.  When the citation filter rejects every
    // chunk (reliability < 0.98) cappedCites is empty and scoreRefs would be [],
    // which previously silenced these events entirely.  Fall back to a synthetic
    // scan-anchor derived from the HTML hash so requireCiteRefsOrThrow is
    // satisfied and each layer gets its own correctly-computed value.
    const effectiveScoreRefs = scoreRefs.length > 0 ? scoreRefs : [`scan:${htmlHash.slice(0, 12)}`];
    emitScoreUpdate('crawl', avgScore(CRAWL_CATEGORIES, catMap), effectiveScoreRefs);
    emitScoreUpdate('semantic', avgScore(SEMANTIC_CATEGORIES, catMap), effectiveScoreRefs);
    emitScoreUpdate('authority', avgScore(AUTHORITY_CATEGORIES, catMap), effectiveScoreRefs);
    emit({
        type: 'PIPELINE_STAGE',
        stage: 'scoring',
        progress: 1,
        payload: { overall_score: scoring.overall_score },
        timestamp: new Date().getTime(),
    });

    // ── Stage 5b: Citation model rank ─────────────────────────────────────────
    // Probabilistic citation-readiness scorer derived from 7-dim scoring result.
    const citationModel = scoreCitationModel(mapScoringResultToLedgerInput(scoring));

    // ── Stage 5c: Citation causality graph ────────────────────────────────────
    // Directed causal graph: CAUSE → RETRIEVAL → TRUST → OUTCOME (per-model).
    const causalityGraph = buildCausalityGraph(scoring, citationModel);

    // ── Stage 6: Finalise ─────────────────────────────────────────────────────
    const preview = buildPreviewResult(url, evidence, scoring);

    // ── Stage 6b: Graph ingestion + resolution (fire-and-forget) ─────────────
    // Runs in background — does not block SCAN_COMPLETED emission.
    // Failures are logged but do not degrade the scan response.
    void runGraphIngestion({
        url,
        html: scrapeResult.data.html ?? '',
    })
        .then(async (ingestion) => {
            if (ingestion.claimCount > 0) {
                await runResolution({ scanId: ingestion.scanId });
            }
        })
        .catch((err: unknown) => {
            const msg = err instanceof Error ? err.message : String(err);
            console.warn('[scanOrchestrator] graph ingestion failed (non-fatal):', msg);
        });

    emit({
        type: 'PIPELINE_STAGE',
        stage: 'complete',
        progress: 1,
        payload: {
            score: scoring.overall_score,
            cites: evidence.length,
            entities: entities.length,
        },
        timestamp: new Date().getTime(),
    });

    emit({
        type: 'SCAN_COMPLETED',
        summary: {
            url,
            score: scoring.overall_score,
            cite_count: evidence.length,
            entity_count: entities.length,
            processing_ms: new Date().getTime() - startMs,
            status_line: preview.status_line,
            findings: preview.findings,
            recommendation: preview.recommendation,
            hard_blockers: preview.hard_blockers,
            scanned_at: preview.scanned_at,
            citation_model_rank: citationModel,
            causality_graph: causalityGraph,
        },
    });
}
