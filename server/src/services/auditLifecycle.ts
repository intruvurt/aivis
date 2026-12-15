import type { AnalysisResponse } from '@aivis/shared-types';

export type AuditLifecycleStatus = 'pending' | 'ready' | 'failed' | 'unavailable';
export type CitationEvidenceBasis =
    | 'live_ai_probe'
    | 'openrouter_probe'
    | 'web_search_corroboration'
    | 'estimated'
    | 'unavailable';

export interface AuditLifecycle {
    status: AuditLifecycleStatus;
    degraded: boolean;
    citation_basis: CitationEvidenceBasis;
    missing_stages: string[];
}

export function deriveCitationEvidenceBasis(result: unknown): CitationEvidenceBasis {
    // A saved multi-model probe is the strongest basis: real answers from live models.
    const measurement = (result as { citation_measurement?: { basis?: string; answers_judged?: number } })?.citation_measurement;
    if (measurement && Number(measurement.answers_judged ?? 0) > 0 && measurement.basis !== 'insufficient_quorum') {
        return 'live_ai_probe';
    }
    const answerPresence = (
        result as {
            answer_presence?: {
                evidence?: Array<{ source?: string; presence_layer?: string }>;
                measurement_status?: string;
            };
        }
    )?.answer_presence;
    // Probes that all failed are not evidence of any kind (provider outage).
    const evidence =
        answerPresence?.measurement_status === 'not_measured'
            ? []
            : Array.isArray(answerPresence?.evidence)
                ? answerPresence.evidence
                : [];
    if (evidence.some((item) => item.source === 'ai_simulation' || item.presence_layer === 'model')) {
        return 'openrouter_probe';
    }
    if (evidence.length > 0) return 'web_search_corroboration';

    const basis = (result as { ai_platform_basis?: string })?.ai_platform_basis;
    return basis === 'measured' || basis === 'real' ? 'live_ai_probe' : 'unavailable';
}

const BASIS_RANK: Record<CitationEvidenceBasis, number> = {
    unavailable: 0,
    estimated: 1,
    web_search_corroboration: 2,
    openrouter_probe: 3,
    live_ai_probe: 4,
};

export function deriveAuditLifecycle(result: unknown): AuditLifecycle {
    const record = (result && typeof result === 'object' ? result : {}) as Partial<AnalysisResponse> & {
        audit_lifecycle?: Partial<AuditLifecycle>;
    };
    const stored = record.audit_lifecycle;
    const answerStatus = record.answer_presence_status as string | undefined;
    // The answer-presence status is the live truth: background checks that
    // finish after the audit is saved flip it to ready/failed. A stored
    // lifecycle written at save time ("pending") must not override that.
    const fromAnswer: AuditLifecycleStatus | null =
        answerStatus === 'ready'
            ? 'ready'
            : answerStatus === 'failed'
                ? 'failed'
                : answerStatus === 'unavailable' || answerStatus === 'skipped'
                    ? 'unavailable'
                    : answerStatus === 'pending'
                        ? 'pending'
                        : null;
    const derivedBasis = deriveCitationEvidenceBasis(record);
    // Answer presence "ran" but every AI probe failed: citation evidence is
    // unavailable, not ready, unless a later live probe measured something.
    const notMeasured =
        (record.answer_presence as { measurement_status?: string } | undefined)?.measurement_status === 'not_measured' &&
        derivedBasis !== 'live_ai_probe';
    const status: AuditLifecycleStatus =
        notMeasured && (fromAnswer === 'ready' || fromAnswer === null)
            ? 'unavailable'
            : fromAnswer ?? stored?.status ?? 'pending';
    const storedBasis = stored?.citation_basis;
    const basis: CitationEvidenceBasis = notMeasured
        ? derivedBasis
        : storedBasis && BASIS_RANK[storedBasis] >= BASIS_RANK[derivedBasis]
            ? storedBasis
            : derivedBasis;
    const unchanged = stored?.status === status && storedBasis === basis;

    return {
        status,
        degraded: unchanged && typeof stored?.degraded === 'boolean'
            ? stored.degraded
            : status !== 'ready' || basis !== 'live_ai_probe',
        citation_basis: basis,
        missing_stages: unchanged && Array.isArray(stored?.missing_stages)
            ? stored!.missing_stages!
            : status === 'ready' ? [] : ['citation_evidence'],
    };
}

export function toAuditStorageStatus(lifecycle: AuditLifecycle): 'pending' | 'completed' | 'failed' | 'unavailable' {
    if (lifecycle.status === 'ready') return 'completed';
    if (lifecycle.status === 'failed') return 'failed';
    if (lifecycle.status === 'unavailable') return 'unavailable';
    return 'pending';
}