import type { EvidenceItem, EvidenceType } from './types.js';
import { computeEvidenceHash, makeEvidenceIdFromHash } from './evidenceUtils.js';

export interface CreateEvidenceInput {
    type: EvidenceType | string;
    source: string;
    targetUrl?: string | null;
    collector: string;
    collectorVersion: string;
    selector?: string | null;
    result: unknown;
    status?: 'VALID' | 'NO_EVIDENCE' | 'PARTIAL' | 'INVALID';
}

export function createEvidenceItem(input: CreateEvidenceInput): EvidenceItem {
    const targetUrl = input.targetUrl ?? null;
    const status = input.status ?? (input.result ? 'VALID' : 'NO_EVIDENCE');

    // compute hash from stable fields only
    const hash = computeEvidenceHash({ type: input.type as any as import('./types.js').EvidenceType, source: input.source, targetUrl, result: input.result });
    const id = makeEvidenceIdFromHash(hash);

    const item: EvidenceItem = {
        id,
        hash,
        type: input.type as EvidenceType,
        source: input.source,
        targetUrl,
        collector: input.collector,
        collectorVersion: input.collectorVersion,
        selector: input.selector ?? undefined,
        status,
        collectedAt: new Date().toISOString(),
        result: input.result,
    };

    return item;
}

export default { createEvidenceItem };
