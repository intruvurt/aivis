import type { EvidenceItem, FindingRecord, FindingStatus } from './types.js';

export interface AuditContext {
    industry?: string;
    keywords?: string[];
    targetUrl?: string;
    // convenience helper
    isSoftwareEntity?: boolean;
}

export enum FindingDecisionEnum {
    CONFIRMED = 'CONFIRMED',
    REJECTED = 'REJECTED',
    NEEDS_REVIEW = 'NEEDS_REVIEW',
    NO_EVIDENCE = 'NO_EVIDENCE',
}

export interface FindingDecision {
    id: string;
    status: FindingDecisionEnum;
    confidence?: number; // 0..1
    severity?: 'low' | 'medium' | 'high';
    evidence?: any; // machine-consumable snippet
    reason?: string;
}

export interface EvidenceRule {
    id: string;
    evaluate(evidence: EvidenceItem[], context: AuditContext, conflicts?: any): FindingRecord[];
}

// Re-export canonical domain types from `types.ts` so rule implementors use the
// single source-of-truth for `EvidenceItem`, `FindingRecord` and `FindingStatus`.
export type { EvidenceItem, FindingRecord, FindingStatus };

export default {};
