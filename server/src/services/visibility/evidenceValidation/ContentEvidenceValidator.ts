import type { AuditSnapshot } from '../aiPipeline/types.js';
import { createEvidenceItem } from './evidenceFactory.js';
import type { EvidenceItem } from './types.js';

export function extractHeadingHierarchy(snapshot: AuditSnapshot): EvidenceItem {
    const html = (snapshot.html || '').toString();
    const headings = [...html.matchAll(/<(h[1-6])[^>]*>(.*?)<\/\1>/ig)].map(m => ({ tag: m[1].toLowerCase(), text: m[2].replace(/<[^>]+>/g, '').trim() }));
    const targetUrl = (snapshot as any).url || (snapshot as any).sourceUrl || null;
    return createEvidenceItem({
        type: 'Content',
        source: 'content_extractor',
        targetUrl,
        collector: 'ContentEvidenceValidator',
        collectorVersion: '1.0.0',
        selector: 'h1-h6',
        result: {
            count: headings.length,
            headings,
        },
        status: headings.length > 0 ? 'VALID' : 'NO_EVIDENCE',
    });
}

export default { extractHeadingHierarchy };
