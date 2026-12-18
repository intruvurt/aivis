/**
 * Public sample report publication eligibility (policy v1).
 *
 * Pure function, no I/O. Evaluated on every public read so a report that
 * changes state drops out (or returns) without a stored flag going stale.
 * Excluded reports are never deleted; owners still reach them through the
 * authenticated audit endpoints.
 *
 * Fail closed: anything missing or unrecognised excludes the report.
 */
export const SAMPLE_REPORT_POLICY_VERSION = 'sample-report-eligibility-v1';

export type SampleReportExclusionReason =
    | 'lifecycle_not_ready'
    | 'score_preliminary'
    | 'score_unsupported'
    | 'answer_presence_failed'
    | 'provenance_unverifiable';

export interface SampleReportEligibility {
    eligible: boolean;
    policy_version: string;
    evaluated_at: string;
    exclusion_reason: SampleReportExclusionReason | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
    Boolean(v) && typeof v === 'object' && !Array.isArray(v);

export function evaluateSampleReportEligibility(
    result: unknown,
    nasScore: unknown,
    now: Date = new Date(),
): SampleReportEligibility {
    const evaluated_at = now.toISOString();
    const exclude = (exclusion_reason: SampleReportExclusionReason): SampleReportEligibility => ({
        eligible: false,
        policy_version: SAMPLE_REPORT_POLICY_VERSION,
        evaluated_at,
        exclusion_reason,
    });

    const r = isRecord(result) ? result : {};
    const lifecycle = isRecord(r.audit_lifecycle) ? r.audit_lifecycle : {};

    // Required stages must be complete. Pending, failed and unavailable
    // lifecycles are all excluded: a pending report is a misleading completion.
    if (lifecycle.status !== 'ready') return exclude('lifecycle_not_ready');

    // A preliminary score is not a final published score.
    if (r.visibility_score_is_preliminary !== false) return exclude('score_preliminary');

    const score = Number(nasScore);
    if (!Number.isFinite(score) || score <= 0 || score > 100) return exclude('score_unsupported');

    // Answer presence is an optional live provider check. A failed one is a
    // disclosed limitation, not an automatic exclusion, unless it left the
    // report with no measured citation basis.
    const answerStatus = r.answer_presence_status;
    if (answerStatus === 'failed' && lifecycle.citation_basis !== 'live_ai_probe') {
        return exclude('answer_presence_failed');
    }

    // Provenance: every recommendation must cite at least one evidence ID.
    // Recommendations with no evidence IDs are unverifiable, so the report is excluded.
    const recs = Array.isArray(r.recommendations) ? (r.recommendations as unknown[]) : [];
    const provenanceOk =
        recs.length > 0 &&
        recs.every(
            (x) =>
                isRecord(x) &&
                Array.isArray(x.evidence_ids) &&
                x.evidence_ids.some((id) => typeof id === 'string' && id.trim().length > 0),
        );
    if (!provenanceOk) return exclude('provenance_unverifiable');

    return { eligible: true, policy_version: SAMPLE_REPORT_POLICY_VERSION, evaluated_at, exclusion_reason: null };
}
