import type { EvidenceItem } from './types.js';
import type { AuditContext, EvidenceRule, FindingRecord } from './ruleTypes.js';
import { FindingStatus, mapLegacyFindingStatus } from './types.js';
import { resolveEvidenceConflicts } from './evidenceConflictResolver.js';
import { executeRule } from './ruleAdapter.js';

export class FindingVerifier {
    rules: EvidenceRule[];

    constructor(rules?: EvidenceRule[]) {
        this.rules = rules ?? [];
    }

    evaluateAll(evidence: EvidenceItem[], context: AuditContext): FindingRecord[] {
        const now = new Date().toISOString();
        const findings: FindingRecord[] = [];

        // resolve conflicts first
        const conflicts = resolveEvidenceConflicts(evidence as EvidenceItem[]);
        const conflictRecord: FindingRecord = {
            id: `conflict:${conflicts.conflictScore}:${now}`,
            key: 'evidence_conflict_detected',
            ruleId: 'evidence_conflict_detected',
            decision: conflicts.decision,
            status: FindingStatus.NEEDS_REVIEW,
            severity: conflicts.severity,
            evidence: evidence || [],
            evidenceIds: conflicts.evidenceIds || [],
            confidence: conflicts.confidence ?? 0,
            reason: conflicts.reason,
            createdAt: now,
            updatedAt: now,
        };
        findings.push(conflictRecord);

        for (const r of this.rules) {
            const recs = executeRule(r, evidence, context, conflicts) || [];
            for (const rec of recs) {
                const record = { ...rec, createdAt: rec.createdAt ?? now, updatedAt: rec.updatedAt ?? now } as FindingRecord;
                findings.push(record);
            }
        }

        return findings;
    }
}

export default FindingVerifier;
