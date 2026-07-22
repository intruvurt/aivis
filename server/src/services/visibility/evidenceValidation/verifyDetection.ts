import type { RawDetection, FindingRecord, EvidenceItem } from './types.js';
import { validateAll } from './EvidenceValidator.js';
import crypto from 'crypto';
import { FindingStatus } from './types.js';

export async function verifyDetection(detection: RawDetection, snapshot: any): Promise<FindingRecord> {
    const now = new Date().toISOString();
    const validation = await validateAll(snapshot);
    const evidenceSet = validation.evidence;

    // simple rules: for missing_h1, we want evidence 'h1' missing from raw_html and empty headings
    let status: FindingRecord['status'] = FindingStatus.REJECTED;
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
            status = FindingStatus.CONFIRMED;
        }
    }

    // default confidence: fraction of validators that support the finding
    const confidence = evidence.length > 0 ? Math.min(1, evidence.filter(e => e.result && e.result !== 'missing').length / evidence.length) : 0;

    const id = crypto.createHash('sha256').update(detection.key + (snapshot.url || '') + now).digest('hex').slice(0, 16);

    const rec: FindingRecord = {
        id,
        key: detection.key,
        status,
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
