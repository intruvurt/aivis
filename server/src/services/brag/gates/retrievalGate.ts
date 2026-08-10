/**
 * RETRIEVAL Gate
 *
 * Purpose: "Can AI find and understand this?"
 *
 * Evaluates whether AI systems can realistically discover and parse the
 * content. Measures "retrieval readiness" — NOT "AI crawler approved".
 *
 * Reuses: EvidenceLedger crawlability evidence (robots_ai_crawlers,
 * ai_crawler_access, llms_txt, canonical, structured_data, headings).
 */

import type { EvidenceItem } from '../../audit/evidenceLedger.js';
import type { BragGateInput, RetrievalGateResult } from '../bragTypes.js';

/** Evidence keys that feed retrieval readiness. */
const RETRIEVAL_EVIDENCE_KEYS = [
    'robots_ai_crawlers',
    'ai_crawler_access',
    'llms_txt',
    'canonical',
    'structured_data',
    'json_ld_completeness',
    'headings',
    'sitemap',
];

/**
 * Run the RETRIEVAL gate.
 * Computes crawlability, structured-data score, and extraction score.
 */
export function runRetrievalGate(input: BragGateInput): RetrievalGateResult {
    const evidenceByKey = new Map<string, EvidenceItem>();
    for (const item of input.evidenceItems) {
        if (item.key) evidenceByKey.set(item.key, item);
    }

    const blockers: string[] = [];

    // 1. Crawlability — robots.txt AI crawler access
    const robots = evidenceByKey.get('robots_ai_crawlers');
    const aiAccess = evidenceByKey.get('ai_crawler_access');
    let crawlable = true;

    if (robots) {
        const value = robots.value as { fetched?: boolean; allows?: Record<string, boolean>; allBlocked?: boolean } | undefined;
        if (value?.allBlocked) {
            crawlable = false;
            blockers.push('Multiple AI crawlers blocked via robots.txt');
        } else if (value?.allows) {
            const blocked = Object.entries(value.allows).filter(([, v]) => v === false).map(([k]) => k);
            if (blocked.length > 0) {
                blockers.push(`AI crawlers blocked: ${blocked.join(', ')}`);
            }
        }
    }

    if (aiAccess) {
        const value = aiAccess.value as Record<string, boolean> | undefined;
        if (value) {
            const blocked = Object.entries(value).filter(([, v]) => !v).map(([k]) => k);
            if (blocked.length === Object.keys(value).length) {
                crawlable = false;
                blockers.push('All major AI crawlers blocked');
            } else if (blocked.length > 0) {
                blockers.push(`Blocked: ${blocked.join(', ')}`);
            }
        }
    }

    // 2. Structured data score (0-100)
    const structuredData = evidenceByKey.get('structured_data');
    const jsonLd = evidenceByKey.get('json_ld_completeness');
    let structuredDataScore = 0;

    if (structuredData) {
        const value = structuredData.value as { blocks?: unknown[]; types?: string[] } | undefined;
        const blockCount = Array.isArray(value?.blocks) ? value.blocks.length : 0;
        structuredDataScore = Math.min(100, blockCount * 25);
    }
    if (jsonLd) {
        const value = jsonLd.value as { completeness?: number } | undefined;
        if (typeof value?.completeness === 'number') {
            structuredDataScore = Math.max(structuredDataScore, Math.round(value.completeness * 100));
        }
    }

    // 3. Extraction score (0-100) — headings, content, canonical
    const headings = evidenceByKey.get('headings');
    const canonical = evidenceByKey.get('canonical');
    const llms = evidenceByKey.get('llms_txt');
    let extractionScore = 0;

    if (headings) {
        const value = headings.value as { h1?: string[]; h2?: string[] } | undefined;
        const h1Count = Array.isArray(value?.h1) ? value.h1.length : 0;
        const h2Count = Array.isArray(value?.h2) ? value.h2.length : 0;
        extractionScore += Math.min(40, h1Count * 20 + h2Count * 5);
    }
    if (canonical && canonical.status === 'present') {
        extractionScore += 20;
    } else if (canonical) {
        blockers.push('Missing or invalid canonical URL');
    }
    if (llms && llms.status === 'present') {
        extractionScore += 10;
    }
    if (input.scrapeSummary?.word_count && input.scrapeSummary.word_count >= 100) {
        extractionScore += 30;
    } else if (input.scrapeSummary?.word_count !== undefined) {
        blockers.push('Thin content (< 100 words)');
    }

    extractionScore = Math.min(100, extractionScore);

    // 4. Overall pass — crawlable AND reasonable extraction
    const passed = crawlable && extractionScore >= 40;
    const confidence = crawlable ? 0.9 : 0.5;

    const evidence = [
        {
            source: 'robots_ai_crawlers',
            claim: 'AI crawler access',
            matchScore: crawlable ? 1.0 : 0.0,
            detail: crawlable ? 'AI crawlers allowed' : 'AI crawlers blocked',
        },
        {
            source: 'structured_data',
            claim: 'Structured data present',
            matchScore: structuredDataScore / 100,
            detail: `structuredDataScore=${structuredDataScore}`,
        },
        {
            source: 'headings',
            claim: 'Content extractable via headings',
            matchScore: extractionScore / 100,
            detail: `extractionScore=${extractionScore}`,
        },
    ];

    return {
        gate: 'RETRIEVAL',
        crawlable,
        structuredDataScore,
        extractionScore,
        blockers,
        passed,
        confidence,
        evidence,
    };
}