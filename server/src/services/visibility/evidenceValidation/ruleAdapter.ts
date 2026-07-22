import type { EvidenceRule } from './ruleTypes.js';
import type { EvidenceItem, FindingRecord } from './types.js';
import type { AuditContext } from './ruleTypes.js';
import crypto from 'crypto';
import { FindingStatus } from './types.js';

export function deterministicFindingId(parts: string[]) {
    const h = crypto.createHash('sha256').update(parts.join('|')).digest('hex');
    return h.slice(0, 16);
}

export function executeRule(
    rule: EvidenceRule,
    evidence: EvidenceItem[],
    context: AuditContext,
    conflicts: any
): FindingRecord[] {
    try {
        const res = rule.evaluate(evidence, context, conflicts);
        return Array.isArray(res) ? res : (res ? [res as any] : []);
    } catch (err) {
        const ids = (evidence || []).map(e => e.id || e.hash).filter(Boolean).join(',');
        const fid = deterministicFindingId([rule.id, 'execution_error', ids || 'none']);
        const now = new Date().toISOString();
        return [
            {
                id: fid,
                key: rule.id,
                ruleId: rule.id,
                status: FindingStatus.REJECTED,
                severity: 'high',
                evidence: evidence || [],
                evidenceIds: (evidence || []).map(e => e.id || e.hash).filter(Boolean),
                confidence: 0,
                reason: `Rule execution failed: ${(err as Error).message}`,
                createdAt: now,
                updatedAt: now,
            } as unknown as FindingRecord,
        ];
    }
}

export default { executeRule, deterministicFindingId };
