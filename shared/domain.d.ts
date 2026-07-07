import type { AnalysisResponse } from '@aivis/shared-types';
export type AuditStatus = "queued" | "running" | "complete" | "failed";
export type Severity = "low" | "medium" | "high";
export type Confidence = "low" | "medium" | "high";
export type VerifiedBy = "crawler" | "parser" | "validator" | "system";
export type Evidence = {
    id: string;
    source: string;
    proof: unknown;
    description: string;
    verifiedBy: VerifiedBy;
};
export type Issue = {
    id: string;
    title: string;
    severity: Severity;
    impactScore: number;
    evidenceIds: string[];
    fix: string;
};
export type CompetitorGap = {
    competitor: string;
    advantage: string;
    missingSignal: string;
};
export type AuditReport = {
    id: string;
    domain: string;
    score: number;
    confidence: Confidence;
    blockers: Issue[];
    evidence: Evidence[];
    competitorGaps: CompetitorGap[];
    createdAt: string;
};
export declare function toAuditReport(result: AnalysisResponse): AuditReport;
//# sourceMappingURL=domain.d.ts.map