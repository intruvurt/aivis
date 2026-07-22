import type { AuditSnapshot } from '../types.js';

export async function detectMisunderstandingsAgent(snapshot: AuditSnapshot) {
    const out: Array<{ problem: string; confidence: number; fix?: string }> = [];
    const text = (snapshot.html || snapshot.title || '').toLowerCase();
    if (text.includes('keyword') && text.includes('ai')) {
        out.push({ problem: 'category_confusion', confidence: 0.85, fix: 'Clarify product category and schema.org/Organization' });
    }
    return out;
}

export default { detectMisunderstandingsAgent };
