/**
 * AUDITABLE Gate
 *
 * Purpose: "Can this be trusted over time?"
 *
 * Compares the current run against a prior snapshot to determine whether
 * findings are stable and reproducible. A finding that appears once and
 * disappears is noise, not evidence.
 *
 * Reuses: audit_score_snapshots table (content_hash, prior_run_id, score).
 * Does NOT create a duplicate snapshot table.
 */

import { createHash } from 'crypto';
import type { BragGateInput, AuditableGateResult, BragSnapshot } from '../bragTypes.js';

function sha256(data: string): string {
    return createHash('sha256').update(data, 'utf8').digest('hex');
}

/** Compute a content hash from the crawl summary + evidence. */
export function computeContentHash(input: BragGateInput): string {
    const parts = [
        input.url,
        input.scrapeSummary?.title ?? '',
        input.scrapeSummary?.word_count?.toString() ?? '',
        input.scrapeSummary?.canonical ?? '',
        JSON.stringify(input.scrapeSummary?.json_ld_blocks ?? []),
        JSON.stringify(input.scrapeSummary?.headings ?? {}),
    ];
    return sha256(parts.join('|'));
}

/** Compute an evidence hash from the evidence items. */
export function computeEvidenceHash(input: BragGateInput): string {
    const items = input.evidenceItems
        .map((e) => `${e.key}:${e.status}:${String(e.value ?? '').slice(0, 200)}`)
        .sort()
        .join('|');
    return sha256(items);
}

/** Compute a drift score (0-1) between two hashes. 0 = identical, 1 = completely different. */
function hashDrift(a: string, b: string): number {
    if (a === b) return 0;
    // Hamming distance on hex chars as a simple proxy for content change.
    let diff = 0;
    const len = Math.min(a.length, b.length);
    for (let i = 0; i < len; i++) {
        if (a[i] !== b[i]) diff++;
    }
    const maxLen = Math.max(a.length, b.length);
    return maxLen === 0 ? 0 : diff / maxLen;
}

/**
 * Run the AUDITABLE gate.
 * Compares current content/evidence hashes against a prior snapshot.
 */
export function runAuditableGate(input: BragGateInput): AuditableGateResult {
    const currentContentHash = computeContentHash(input);
    const currentEvidenceHash = computeEvidenceHash(input);
    const prior = input.priorSnapshot;

    if (!prior) {
        // No baseline — first run. Cannot assert stability yet.
        return {
            gate: 'AUDITABLE',
            passed: true, // Nothing to contradict on first run
            confidence: 0.3, // Low confidence — no baseline
            hasBaseline: false,
            contentDrift: 0,
            evidenceDrift: 0,
            scoreDelta: 0,
            evidence: [
                {
                    source: 'snapshot',
                    claim: 'No prior snapshot exists',
                    matchScore: 0.3,
                    detail: 'First run — establishing baseline. Re-audit to confirm stability.',
                },
            ],
        };
    }

    const contentDrift = hashDrift(prior.contentHash, currentContentHash);
    const evidenceDrift = hashDrift(prior.evidenceHash, currentEvidenceHash);

    // Score delta is computed by the orchestrator after the full score is derived.
    // Here we default to 0; the orchestrator patches it with the real delta.
    const delta = 0;

    // A finding is "auditable" if content is stable (low drift) OR the change is explainable.
    // High drift means the page changed — findings may not be reproducible.
    const passed = contentDrift < 0.5;
    const confidence = passed ? Math.max(0.3, 1 - contentDrift) : 0.2;

    return {
        gate: 'AUDITABLE',
        passed,
        confidence,
        hasBaseline: true,
        contentDrift,
        evidenceDrift,
        scoreDelta: delta,
        evidence: [
            {
                source: 'snapshot',
                claim: 'Content stability',
                matchScore: 1 - contentDrift,
                detail: `contentDrift=${contentDrift.toFixed(3)}`,
            },
            {
                source: 'snapshot',
                claim: 'Evidence stability',
                matchScore: 1 - evidenceDrift,
                detail: `evidenceDrift=${evidenceDrift.toFixed(3)}`,
            },
        ],
    };
}

/** Build a snapshot record for persistence. */
export function buildSnapshot(
    input: BragGateInput,
    score: number,
): BragSnapshot {
    return {
        id: input.auditId,
        entityId: input.entityName,
        scanId: input.auditId,
        contentHash: computeContentHash(input),
        evidenceHash: computeEvidenceHash(input),
        score,
        createdAt: new Date().toISOString(),
        findingsJson: JSON.stringify(input.ruleResults.map((r) => ({ id: r.ruleId, passed: r.passed }))),
    };
}