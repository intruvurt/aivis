import type { EvidenceItem } from './types.js';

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

export interface FindingRecord {
    id: string;
    key: string;
    status: FindingDecision['status'];
    severity?: FindingDecision['severity'];
    evidence: any[];
    confidence?: number;
    reason?: string;
    createdAt: string;
    updatedAt: string;
}

export default {};
