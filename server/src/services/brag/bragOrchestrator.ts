/**
 * BRAG Orchestrator
 *
 * Sequences the four gates (BASED → RETRIEVAL → AUDITABLE → GRADING) over
 * the canonical evidence, citation, and scoring services. Produces an
 * explainable, evidence-linked BRAG result.
 *
 * This is an orchestration layer — it does NOT duplicate evidence extraction,
 * rule evaluation, or scoring. It consumes those outputs and adds the four-gate
 * validation + persistence.
 */

import { createHash } from 'crypto';
import type { BragFinding, CiteLedgerEntry } from '@aivis/shared-types';
import type { BragGateInput, BragResult, BragSnapshot } from './bragTypes.js';
import { runBasedGate } from './gates/basedGate.js';
import { runRetrievalGate } from './gates/retrievalGate.js';
import { runAuditableGate, buildSnapshot } from './gates/auditableGate.js';
import { runGradingGate } from './gates/gradingGate.js';
import { computeBragScore } from './bragScore.js';
import { loadPriorSnapshot, persistSnapshot, persistBragTrail } from './bragEvidenceStore.js';

const BRAG_VERSION = '1.0.0';

function sha256(data: string): string {
    return createHash('sha256').update(data, 'utf8').digest('hex');
}

/** Build the cite ledger hash chain from findings. */
function buildCiteLedger(findings: BragFinding[]): CiteLedgerEntry[] {
    let previousHash = '0'.repeat(64);
    return findings.map((f, i) => {
        const contentHash = sha256(JSON.stringify(f));
        const chainHash = sha256(previousHash + contentHash);
        const entry: CiteLedgerEntry = {
            sequence: i,
            brag_id: f.brag_id,
            content_hash: contentHash,
            previous_hash: previousHash,
            chain_hash: chainHash,
            timestamp: new Date().toISOString(),
        };
        previousHash = chainHash;
        return entry;
    });
}

/**
 * Run the full BRAG framework for one audit.
 *
 * @param input The gate inputs (evidence, rules, AI recommendations, crawl summary).
 * @param opts Optional persistence controls.
 */
export async function runBragFramework(
    input: BragGateInput,
    opts: {
        userId?: string;
        workspaceId?: string | null;
        persist?: boolean;
        /**
         * Read the prior snapshot but skip writes. Callers whose audits row is
         * not saved yet must use this, then call persistBragFrameworkResult
         * once it is (audit_score_snapshots.audit_id references audits.id).
         */
        deferWrites?: boolean;
    } = {},
): Promise<BragResult> {
    const { userId, workspaceId, persist = true, deferWrites = false } = opts;

    // ── Load prior snapshot for AUDITABLE gate ─────────────────────────────
    let priorSnapshot: BragSnapshot | null = null;
    if (persist) {
        priorSnapshot = await loadPriorSnapshot(input.url, input.auditId);
    }

    // ── Gate 1: BASED ──────────────────────────────────────────────────────
    const based = runBasedGate(input);

    // ── Gate 2: RETRIEVAL ──────────────────────────────────────────────────
    const retrieval = runRetrievalGate(input);

    // ── Gate 3: AUDITABLE ──────────────────────────────────────────────────
    const auditable = runAuditableGate({ ...input, priorSnapshot });

    // ── Score (before grading, so grading can rank by impact) ─────────────
    const { score, deductions } = computeBragScore(
        based.findings,
        { crawlable: retrieval.crawlable, extractionScore: retrieval.extractionScore },
        { passed: auditable.passed, contentDrift: auditable.contentDrift, hasBaseline: auditable.hasBaseline },
    );

    // Patch the auditable score delta with the real delta vs prior.
    if (priorSnapshot) {
        auditable.scoreDelta = Math.abs(score - priorSnapshot.score);
    }

    // ── Gate 4: GRADING ────────────────────────────────────────────────────
    const grading = runGradingGate(input, based.findings);

    // ── Assemble final findings (deduplicated, ranked) ────────────────────
    const findings = grading.rankedFindings.map(({ impactScore, priority, ...f }) => f);

    // ── Cite ledger hash chain ─────────────────────────────────────────────
    const citeLedger = buildCiteLedger(findings);
    const rootHash = citeLedger.length > 0 ? citeLedger[citeLedger.length - 1].chain_hash : '0'.repeat(64);

    // ── Recommendations ────────────────────────────────────────────────────
    const recommendations = grading.rankedFindings.slice(0, 5).map((f) => ({
        issue: f.title,
        evidence: f.evidence_keys.join(', ') || 'no evidence key',
        fix: f.remediation ?? 'Review and remediate the underlying signal',
        expectedImpact: `priority=${f.priority}, impactScore=${f.impactScore}`,
    }));

    const result: BragResult = {
        framework: 'BRAG',
        version: BRAG_VERSION,
        auditId: input.auditId,
        url: input.url,
        score,
        gates: { based, retrieval, auditable, grading },
        findings,
        citeLedger,
        rootHash,
        recommendations,
        validatedAt: new Date().toISOString(),
    };

    // ── Persistence ────────────────────────────────────────────────────────
    if (persist && !deferWrites) {
        await persistBragFrameworkResult(input, result, { userId, workspaceId });
    }

    return result;
}

/** Write the BRAG snapshot and trail. The audits row for input.auditId must exist. */
export async function persistBragFrameworkResult(
    input: BragGateInput,
    result: BragResult,
    opts: { userId?: string; workspaceId?: string | null; visibilityScore?: number },
): Promise<void> {
    if (opts.userId) {
        const snapshot = buildSnapshot(input, opts.visibilityScore ?? result.score);
        await persistSnapshot(snapshot, opts.userId, opts.workspaceId, input.url);
    }
    await persistBragTrail(input.auditId, result.findings);
}