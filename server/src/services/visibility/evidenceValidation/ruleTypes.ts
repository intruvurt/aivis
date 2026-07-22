import type { EvidenceItem, FindingRecord } from './types.js';
import { FindingStatus } from './types.js';

export interface AuditContext {
    industry?: string;
    keywords?: string[];
    targetUrl?: string;
    // convenience helper
    isSoftwareEntity?: boolean;
}

// Reuse the canonical FindingStatus enum from types.ts for decision values.
export const FindingDecisionEnum = FindingStatus;

export interface FindingDecision {
    id: string;
    status: FindingStatus;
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
