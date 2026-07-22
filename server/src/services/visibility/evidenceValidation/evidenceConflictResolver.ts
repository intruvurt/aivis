import type { EvidenceItem } from './types.js';

export type ConflictDecision = 'CONFIRMED' | 'REJECTED' | 'NEEDS_REVIEW' | 'NO_EVIDENCE';

const SOURCE_WEIGHTS: Record<string, number> = {
    schema_parser: 0.9,
    rendered_dom: 0.7,
    content_extractor: 0.8,
    raw_html: 0.6,
};

function reliabilityForSource(src: string) {
    return SOURCE_WEIGHTS[src] ?? 0.6;
}

function shallowCompareResults(a: any, b: any) {
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return { total: 0, contradictions: 0 };
    const keys = Array.from(new Set([...Object.keys(a), ...Object.keys(b)]));
    let total = 0;
    let contradictions = 0;
    for (const k of keys) {
        const va = a[k];
        const vb = b[k];
        if (va === undefined || vb === undefined) continue;
        total += 1;
        // coarse compare; stringify for objects
        const sa = typeof va === 'object' ? JSON.stringify(va) : String(va);
        const sb = typeof vb === 'object' ? JSON.stringify(vb) : String(vb);
        if (sa !== sb) contradictions += 1;
    }
    return { total, contradictions };
}

export function resolveEvidenceConflicts(evidences: EvidenceItem[]) {
    const ids = evidences.map(e => e.id || e.hash).filter(Boolean);
    if (!evidences || evidences.length === 0) {
        return { decision: 'NO_EVIDENCE' as ConflictDecision, confidence: 0, conflictScore: 0, severity: 'low', reason: 'no evidence', evidenceIds: ids };
    }

    if (evidences.length === 1) {
        return { decision: 'CONFIRMED' as ConflictDecision, confidence: 1, conflictScore: 0, severity: 'low', reason: 'single source', evidenceIds: ids };
    }

    // pairwise compare and aggregate
    let totalCompared = 0;
    let totalContradictions = 0;
    let weightSum = 0;
    for (let i = 0; i < evidences.length; i++) {
        for (let j = i + 1; j < evidences.length; j++) {
            const a = evidences[i];
            const b = evidences[j];
            const { total, contradictions } = shallowCompareResults(a.result as any, b.result as any);
            totalCompared += total;
            totalContradictions += contradictions;
            weightSum += (reliabilityForSource(String(a.source)) + reliabilityForSource(String(b.source))) / 2;
        }
    }

    const avgWeight = weightSum > 0 ? weightSum / ((evidences.length * (evidences.length - 1)) / 2) : 0.6;
    const conflictRatio = totalCompared > 0 ? totalContradictions / totalCompared : 0;
    const conflictScore = conflictRatio * avgWeight;

    let decision: ConflictDecision = 'CONFIRMED';
    let severity: 'low' | 'medium' | 'high' = 'low';
    let reason = '';

    if (totalCompared === 0) {
        decision = 'CONFIRMED';
        reason = 'no comparable fields';
    } else if (conflictScore <= 0.3) {
        decision = 'CONFIRMED';
        reason = 'agreement';
    } else if (conflictScore <= 0.7) {
        decision = 'NEEDS_REVIEW';
        severity = 'medium';
        reason = 'partial disagreement across sources';
    } else {
        decision = 'NEEDS_REVIEW';
        severity = 'high';
        reason = 'strong disagreement across sources';
    }

    // confidence inversely proportional to conflictScore
    const confidence = Math.max(0, 1 - conflictScore);

    return { decision, confidence, conflictScore, severity, reason, evidenceIds: ids };
}

export default { resolveEvidenceConflicts };
