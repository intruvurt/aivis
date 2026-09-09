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
    const answerPresence = (result as { answer_presence?: { evidence?: Array<{ source?: string; presence_layer?: string }> } })
        ?.answer_presence;
    const evidence = Array.isArray(answerPresence?.evidence) ? answerPresence.evidence : [];
    if (evidence.some((item) => item.source === 'ai_simulation' || item.presence_layer === 'model')) {
        return 'openrouter_probe';
    }
    if (evidence.length > 0) return 'web_search_corroboration';

    const basis = (result as { ai_platform_basis?: string })?.ai_platform_basis;
    return basis === 'measured' || basis === 'real' ? 'live_ai_probe' : 'unavailable';
}

export function deriveAuditLifecycle(result: unknown): AuditLifecycle {
    const record = (result && typeof result === 'object' ? result : {}) as Partial<AnalysisResponse> & {
        audit_lifecycle?: Partial<AuditLifecycle>;
    };
    const answerStatus = record.answer_presence_status;
    const status: AuditLifecycleStatus =
        record.audit_lifecycle?.status === 'pending' || answerStatus === 'pending'
            ? 'pending'
            : record.audit_lifecycle?.status === 'failed' || answerStatus === 'failed'
                ? 'failed'
                : record.audit_lifecycle?.status === 'unavailable' || answerStatus === 'unavailable' || answerStatus === 'skipped'
                    ? 'unavailable'
                    : record.audit_lifecycle?.status === 'ready' || answerStatus === 'ready'
                        ? 'ready'
                        : 'pending';
    const basis = record.audit_lifecycle?.citation_basis || deriveCitationEvidenceBasis(record);

    return {
        status,
        degraded: record.audit_lifecycle?.degraded ?? (status !== 'ready' || basis !== 'live_ai_probe'),
        citation_basis: basis,
        missing_stages: record.audit_lifecycle?.missing_stages ?? (status === 'ready' ? [] : ['citation_evidence']),
    };
}

export function toAuditStorageStatus(lifecycle: AuditLifecycle): 'pending' | 'completed' | 'failed' | 'unavailable' {
    if (lifecycle.status === 'ready') return 'completed';
    if (lifecycle.status === 'failed') return 'failed';
    if (lifecycle.status === 'unavailable') return 'unavailable';
    return 'pending';
}