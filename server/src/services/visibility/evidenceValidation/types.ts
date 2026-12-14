export type EvidenceType =
    | 'Schema'
    | 'HTML'
    | 'Robots'
    | 'Canonical'
    | 'Metadata'
    | 'LinkGraph'
    | 'Citation'
    | 'Entity'
    | 'Content'
    | 'Unknown';

export type EvidenceSource = 'raw_html' | 'rendered_dom' | 'content_extractor' | 'schema_parser' | 'header' | string;

export interface EvidenceItem {
    id: string; // deterministic, derived from hash
    hash: string; // sha256:... canonical hash of normalized payload

    type: EvidenceType;
    source: EvidenceSource;

    targetUrl: string | null;

    collector: string; // which validator produced this
    collectorVersion: string;

    selector?: string;

    // normalized status of the observation
    status: 'VALID' | 'INVALID' | 'PARTIAL' | 'NO_EVIDENCE';

    // ISO timestamp string when collected
    collectedAt: string;

    result: unknown;

    // backward-compatible fields (some callers may still reference)
    timestamp?: string;
}

export enum FindingStatus {
    CONFIRMED = 'CONFIRMED',
    REJECTED = 'REJECTED',
    NEEDS_REVIEW = 'NEEDS_REVIEW',
    NO_EVIDENCE = 'NO_EVIDENCE',
}

export function mapLegacyFindingStatus(input?: string | null): FindingStatus {
    if (!input) return FindingStatus.NO_EVIDENCE;
    const n = String(input).toUpperCase();
    switch (n) {
        case 'VERIFIED':
        case 'CONFIRMED':
            return FindingStatus.CONFIRMED;
        case 'FAILED':
        case 'REJECTED':
            return FindingStatus.REJECTED;
        case 'NEEDS_REVIEW':
            return FindingStatus.NEEDS_REVIEW;
        case 'NO_EVIDENCE':
        default:
            return FindingStatus.NO_EVIDENCE;
    }
}

export interface FindingRecord {
    id: string;
    key: string; // canonical finding key, e.g. 'missing_h1'
    status: FindingStatus;
    severity?: 'low' | 'medium' | 'high' | string;
    reason?: string;
    evidence: EvidenceItem[];
    // optional structured decision for conflict findings
    ruleId?: string;
    decision?: string;
    evidenceIds?: string[];
    confidence: number; // 0..1 derived from evidence
    impact?: string;
    recommendation?: string;
    // Structured, evidence-derived facts behind the finding (e.g. which schema
    // entities were detected / missing).
    details?: Record<string, unknown>;
    createdAt: string;
    updatedAt: string;
}

export interface RawDetection {
    key: string;
    message?: string;
    data?: any;
}

export default {};
