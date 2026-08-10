/**
 * BASED Gate
 *
 * Purpose: "Can AI verify this claim?"
 *
 * Validates that every finding maps to a specific, observable piece of
 * evidence from the crawl. A claim with no grounded evidence is rejected
 * before it can surface to the user.
 *
 * Reuses: EvidenceLedger evidence items + rule engine results.
 * Does NOT duplicate: the evidence extraction or rule evaluation.
 */

import { createHash } from 'crypto';
import type { BragFinding } from '@aivis/shared-types';
import type { EvidenceItem } from '../../audit/evidenceLedger.js';
import type { RuleResult } from '../../audit/ruleEngine.js';
import type { BasedGateResult, BragGateEvidence, BragGateInput } from '../bragTypes.js';

/** Rule ID → evidence key mapping (canonical, mirrors bragGate.ts). */
const RULE_EVIDENCE_MAP: Record<string, string[]> = {
    C01: ['robots_ai_crawlers'],
    C02: ['ai_crawler_access'],
    C03: ['llms_txt'],
    I01: ['canonical'],
    I02: ['link_profile'],
    I03: ['link_profile'],
    I04: ['sitemap'],
    R01: ['page_load_ms'],
    R02: ['lcp_ms'],
    R03: ['image_count'],
    R04: ['image_alt_coverage'],
    M01: ['title'],
    M02: ['meta_description'],
    M03: ['og_title'],
    M04: ['og_description'],
    M05: ['og_image'],
    M06: ['lang'],
    S01: ['structured_data'],
    S02: ['structured_data'],
    S03: ['json_ld_completeness'],
    S04: ['structured_data'],
    E01: ['headings'],
    E02: ['headings'],
    E03: ['title', 'og_title'],
    CT01: ['word_count'],
    CT02: ['question_h2s'],
    CT03: ['tldr_block'],
    CI01: ['meta_description'],
    CI02: ['meta_description', 'og_description'],
    CI03: ['meta_description'],
    T01: ['structured_data'],
    T02: ['word_count'],
    T03: ['title', 'og_title'],
    EC01: ['ecommerce_platform'],
    EC02: ['product_schema'],
    EC03: ['offer_schema'],
    EC04: ['aggregate_rating_schema'],
    EC05: ['breadcrumb_schema'],
    AU01: ['structured_data'],
    AU02: ['link_profile'],
    AU03: ['structured_data'],
};

/** Severity → point deduction (canonical). */
const SEVERITY_WEIGHTS: Record<string, number> = {
    critical: 15,
    high: 8,
    medium: 4,
    low: 1.5,
    info: 0,
};

function sha256(data: string): string {
    return createHash('sha256').update(data, 'utf8').digest('hex');
}

function canonicalJson(obj: unknown): string {
    return JSON.stringify(obj, Object.keys(obj as Record<string, unknown>).sort());
}

function bragId(source: string, key: string, evidenceSnapshot: string): string {
    const digest = sha256(`${source}|${key}|${evidenceSnapshot}`).slice(0, 12);
    return `BRAG-${source}-${digest}`;
}

/** Find the evidence item for a rule via direct keys or RULE_EVIDENCE_MAP. */
function findRuleEvidence(
    ruleId: string,
    directKeys: string[],
    evidenceByKey: Map<string, EvidenceItem>,
): EvidenceItem | null {
    for (const key of directKeys) {
        const item = evidenceByKey.get(key);
        if (item) return item;
    }
    const mapped = RULE_EVIDENCE_MAP[ruleId];
    if (mapped) {
        for (const key of mapped) {
            const item = evidenceByKey.get(key);
            if (item) return item;
        }
    }
    return null;
}

/** Find evidence items matching an AI recommendation's keywords/evidence IDs. */
function findRecEvidence(
    rec: { title: string; description?: string; evidence_ids?: string[] },
    evidenceByKey: Map<string, EvidenceItem>,
): EvidenceItem[] {
    const matches: EvidenceItem[] = [];
    const seen = new Set<string>();

    // 1. Direct evidence IDs
    for (const eid of rec.evidence_ids ?? []) {
        const item = evidenceByKey.get(eid);
        if (item && !seen.has(item.key)) {
            matches.push(item);
            seen.add(item.key);
        }
    }

    // 2. Keyword matching on title/description
    const text = `${rec.title} ${rec.description ?? ''}`.toLowerCase();
    const keywords = [
        'schema', 'json-ld', 'structured data', 'title', 'heading', 'h1', 'h2',
        'meta description', 'description', 'open graph', 'canonical', 'robots',
        'crawl', 'llms.txt', 'sitemap', 'image', 'alt text', 'content', 'faq',
        'question', 'speed', 'performance', 'ecommerce', 'product', 'breadcrumb',
        'rating', 'language',
    ];
    for (const kw of keywords) {
        if (text.includes(kw)) {
            for (const [key, item] of evidenceByKey) {
                if (key.includes(kw.replace(/[^a-z0-9]/g, '')) && !seen.has(key)) {
                    matches.push(item);
                    seen.add(key);
                }
            }
        }
    }

    return matches;
}

/**
 * Run the BASED gate.
 * Validates rule results and AI recommendations against evidence items.
 */
export function runBasedGate(input: BragGateInput): BasedGateResult {
    const evidenceByKey = new Map<string, EvidenceItem>();
    for (const item of input.evidenceItems) {
        if (item.key) evidenceByKey.set(item.key, item);
    }

    const findings: BragFinding[] = [];
    const evidence: BragGateEvidence[] = [];
    let rejectedCount = 0;

    // 1. Validate failed rule-engine results
    for (const rule of input.ruleResults) {
        if (rule.passed) continue;

        const evidenceItem = findRuleEvidence(rule.ruleId, [], evidenceByKey);
        if (!evidenceItem) {
            rejectedCount++;
            continue;
        }

        const snapshot = canonicalJson({
            key: evidenceItem.key,
            status: evidenceItem.status,
            value: String(evidenceItem.value ?? '').slice(0, 200),
        });

        findings.push({
            brag_id: bragId('rule', rule.ruleId, snapshot),
            source: 'rule',
            rule_id: rule.ruleId,
            title: rule.title,
            severity: rule.severity,
            is_hard_blocker: rule.hardBlocker,
            evidence_keys: [evidenceItem.key],
            evidence_statuses: [evidenceItem.status],
            evidence_value: String(evidenceItem.value ?? '').slice(0, 500),
            confidence: 1.0,
            family: rule.family,
            remediation: rule.remediationKey ?? undefined,
        });

        evidence.push({
            source: `rule:${rule.ruleId}`,
            claim: rule.title,
            matchScore: 1.0,
            detail: `Grounded in evidence key "${evidenceItem.key}" (status: ${evidenceItem.status})`,
        });
    }

    // 2. Validate AI recommendations
    for (const rec of input.aiRecommendations) {
        const matchedEvidence = findRecEvidence(rec, evidenceByKey);
        if (!matchedEvidence.length) {
            rejectedCount++;
            continue;
        }

        const primary = matchedEvidence[0];
        const snapshot = canonicalJson({
            key: primary.key,
            status: primary.status,
            value: String(primary.value ?? '').slice(0, 200),
        });

        const severityMap: Record<string, BragFinding['severity']> = {
            critical: 'critical',
            high: 'high',
            medium: 'medium',
            low: 'low',
        };
        const severity = severityMap[String(rec.priority ?? 'medium').toLowerCase()] ?? 'medium';

        findings.push({
            brag_id: bragId('ai', (rec.title || '').slice(0, 80), snapshot),
            source: 'ai',
            title: rec.title || 'Untitled recommendation',
            severity,
            is_hard_blocker: false,
            evidence_keys: matchedEvidence.map((e) => e.key),
            evidence_statuses: matchedEvidence.map((e) => e.status),
            confidence: Math.min(1, matchedEvidence.length * 0.3 + 0.4),
        });

        evidence.push({
            source: 'ai-recommendation',
            claim: rec.title,
            matchScore: Math.min(1, matchedEvidence.length * 0.3 + 0.4),
            detail: `Grounded in ${matchedEvidence.length} evidence item(s)`,
        });
    }

    // 3. Python-style cross-checks (thin content, title length, meta desc length)
    if (input.scrapeSummary) {
        const ss = input.scrapeSummary;

        if (typeof ss.word_count === 'number' && ss.word_count < 100) {
            findings.push({
                brag_id: bragId('python', 'thin_content', String(ss.word_count)),
                source: 'python',
                title: 'Critically thin content detected',
                severity: 'critical',
                is_hard_blocker: false,
                evidence_keys: ['word_count'],
                evidence_statuses: ['present'],
                evidence_value: String(ss.word_count),
                confidence: 1.0,
            });
            evidence.push({
                source: 'crawl',
                claim: 'Critically thin content detected',
                matchScore: 1.0,
                detail: `word_count=${ss.word_count}`,
            });
        }

        if (ss.title && (ss.title.length < 10 || ss.title.length > 100)) {
            findings.push({
                brag_id: bragId('python', 'title_length', String(ss.title.length)),
                source: 'python',
                title: 'Title length outside optimal range',
                severity: 'medium',
                is_hard_blocker: false,
                evidence_keys: ['title'],
                evidence_statuses: ['present'],
                evidence_value: ss.title.slice(0, 100),
                confidence: 1.0,
            });
            evidence.push({
                source: 'crawl',
                claim: 'Title length outside optimal range',
                matchScore: 1.0,
                detail: `title_length=${ss.title.length}`,
            });
        }

        if (ss.meta_description && (ss.meta_description.length < 50 || ss.meta_description.length > 320)) {
            findings.push({
                brag_id: bragId('python', 'meta_desc_length', String(ss.meta_description.length)),
                source: 'python',
                title: 'Meta description length outside optimal range',
                severity: 'low',
                is_hard_blocker: false,
                evidence_keys: ['meta_description'],
                evidence_statuses: ['present'],
                evidence_value: ss.meta_description.slice(0, 200),
                confidence: 1.0,
            });
            evidence.push({
                source: 'crawl',
                claim: 'Meta description length outside optimal range',
                matchScore: 1.0,
                detail: `meta_desc_length=${ss.meta_description.length}`,
            });
        }
    }

    // Confidence = fraction of claims that found evidence
    const totalClaims = findings.length + rejectedCount;
    const confidence = totalClaims > 0 ? findings.length / totalClaims : 1.0;

    return {
        gate: 'BASED',
        passed: rejectedCount === 0,
        confidence,
        evidence,
        findings,
        rejectedCount,
    };
}

/** Export severity weights for the GRADING gate to reuse. */
export const BASED_SEVERITY_WEIGHTS = SEVERITY_WEIGHTS;