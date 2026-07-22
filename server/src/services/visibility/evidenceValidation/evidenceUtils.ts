import { createHash } from 'crypto';
import type { EvidenceItem } from './types.js';

export function normalizeEvidence(e: Partial<EvidenceItem>) {
    // Keep deterministic keys and remove volatile fields like timestamp and id/hash
    return {
        source: e.source,
        collector: e.collector,
        collectorVersion: e.collectorVersion,
        selector: e.selector ?? null,
        result: e.result ?? null,
        targetUrl: e.targetUrl ?? null,
    };
}

export function computeEvidenceHash(e: Partial<EvidenceItem>): string {
    const normalized = normalizeEvidence(e);
    const payload = JSON.stringify(normalized);
    return 'sha256:' + createHash('sha256').update(payload).digest('hex');
}

export function makeEvidenceIdFromHash(hash: string) {
    return `evidence:${hash}`;
}

export default { normalizeEvidence, computeEvidenceHash, makeEvidenceIdFromHash };
