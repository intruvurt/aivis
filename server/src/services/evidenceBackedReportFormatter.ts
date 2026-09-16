/**
 * Evidence-Backed Public Report Formatter
 *
 * Replaces the static template copy in publicReportLinks.ts with
 * evidence-gated claims. Every factual statement in the public report
 * must trace to a CanonicalEvidenceRecord.
 *
 * The formatter:
 * - Checks public report gates before emitting claims
 * - Only emits "cited across major AI engines" when evidence supports it
 * - Includes score provenance (raw vs capped)
 * - Includes provider coverage
 * - Does NOT fabricate claims or use score-band logic
 */

import {
    CanonicalAuditResult,
    CanonicalPublicReportGate,
    isCanonicalGateSatisfied,
} from '@aivis/shared-types';

export interface ReportFormatterInput {
    entityName: string;
    canonicalResult: CanonicalAuditResult;
    reportUrl: string;
}

export interface FormattedReport {
    text: string;
    gates_evaluated: Array<{
        claim: string;
        eligible: boolean;
        emitted: boolean;
        supporting_evidence_count: number;
    }>;
    score_provenance: {
        raw_score: number | null;
        final_score: number | null;
        capped: boolean;
        cap_reason: string | null;
        blocker_count: number;
    };
    provider_coverage: {
        configured: number;
        executed: number;
        successful: number;
        failed: number;
        not_checked: number;
    };
}

/**
 * Format the public report based on canonical evidence.
 *
 * Unlike the old template-based formatter, this:
 * 1. Only emits "cited across major AI engines" when the gate is satisfied
 * 2. Includes score provenance (raw vs capped)
 * 3. Includes provider coverage
 * 4. Does not infer claims from score bands
 */
export function formatEvidenceBackedReport(input: ReportFormatterInput): FormattedReport {
    const { entityName, canonicalResult, reportUrl } = input;
    const gates_evaluated: FormattedReport['gates_evaluated'] = [];
    const lines: string[] = [];

    lines.push(`We audited ${entityName}'s AI citation readiness.`);
    lines.push('');

    const finalScore = canonicalResult.score_provenance.final_score;
    const rawScore = canonicalResult.score_provenance.raw_score;
    const capped = canonicalResult.score_provenance.capped;

    if (finalScore !== null) {
        if (capped && rawScore !== null && rawScore !== finalScore) {
            lines.push(`Score: ${finalScore}/100 (capped from raw ${rawScore})`);
        } else {
            lines.push(`Score: ${finalScore}/100`);
        }
    } else {
        lines.push(`Score: unavailable`);
    }
    lines.push('');

    // Evaluate each public report gate
    for (const gate of canonicalResult.public_report_gates) {
        const satisfied = isCanonicalGateSatisfied(gate);
        gates_evaluated.push({
            claim: gate.claim,
            eligible: gate.eligible,
            emitted: satisfied,
            supporting_evidence_count: gate.supporting_evidence_ids.length,
        });

        if (satisfied) {
            // Only emit the claim when evidence supports it
            if (gate.claim === 'cited across major AI engines') {
                lines.push(`${entityName} is cited across major AI engines based on ${gate.supporting_evidence_ids.length} evidence records.`);
            } else {
                lines.push(`${entityName}: ${gate.claim}`);
            }
        } else {
            // Explicitly state when a claim is NOT supported by evidence
            lines.push(`${entityName}: insufficient evidence to claim "${gate.claim}" (${gate.supporting_evidence_ids.length}/${gate.minimum_evidence_count} required).`);
        }
    }

    lines.push('');
    lines.push(`Full report: ${reportUrl}`);

    // Build score provenance summary
    const score_provenance: FormattedReport['score_provenance'] = {
        raw_score: canonicalResult.score_provenance.raw_score,
        final_score: canonicalResult.score_provenance.final_score,
        capped: canonicalResult.score_provenance.capped,
        cap_reason: canonicalResult.score_provenance.cap_reason,
        blocker_count: canonicalResult.score_provenance.blocker_count,
    };

    // Build provider coverage summary
    const pc = canonicalResult.score_provenance.provider_coverage;
    const provider_coverage: FormattedReport['provider_coverage'] = {
        configured: pc.configured.length,
        executed: pc.executed.length,
        successful: pc.successful.length,
        failed: pc.failed.length,
        not_checked: pc.not_checked.length,
    };

    return {
        text: lines.join('\n'),
        gates_evaluated,
        score_provenance,
        provider_coverage,
    };
}
