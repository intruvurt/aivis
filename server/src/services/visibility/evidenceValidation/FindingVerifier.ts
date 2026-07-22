import type { EvidenceItem } from './types.js';
import type { AuditContext, EvidenceRule, FindingRecord } from './ruleTypes.js';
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
            status: 'VALIDATING',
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
import type { RawDetection, FindingRecord, EvidenceItem } from './types.js';
import { validateAll } from './EvidenceValidator.js';
import crypto from 'crypto';

export function verifyDetection(detection: RawDetection, snapshot: any): FindingRecord {
    const now = new Date().toISOString();
    const evidenceSet = validateAll(snapshot).evidence;

    // simple rules: for missing_h1, we want evidence 'h1' missing from raw_html and empty headings
    let status: FindingRecord['status'] = 'FAILED';
    const evidence: EvidenceItem[] = [];
    for (const e of evidenceSet) {
        evidence.push(e);
    }

    // rule engine
    if (detection.key === 'missing_h1') {
        const rawH1 = evidence.find(e => e.source === 'raw_html' && e.selector === 'h1');
        const headings = evidence.find(e => e.source === 'content_extractor');
        const missingRaw = rawH1 && rawH1.result === 'missing';
        const noHeadings = headings && Array.isArray(headings.result) && headings.result.length === 0;
        if (missingRaw && noHeadings) {
            status = 'VERIFIED';
        }
    }

    // default confidence: fraction of validators that support the finding
    const confidence = evidence.length > 0 ? Math.min(1, evidence.filter(e => e.result && e.result !== 'missing').length / evidence.length) : 0;

    const id = crypto.createHash('sha256').update(detection.key + (snapshot.url || '') + now).digest('hex').slice(0, 16);

    const rec: FindingRecord = {
        id,
        key: detection.key,
        status: status === 'VERIFIED' ? 'VERIFIED' : 'FAILED',
        evidence,
        confidence,
        impact: detection.data?.impact || undefined,
        recommendation: detection.data?.recommendation || undefined,
        createdAt: now,
        updatedAt: now,
    };

    return rec;
}

export default { verifyDetection };
