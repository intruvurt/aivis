import type { AuditSnapshot } from '../aiPipeline/types.js';
import { createEvidenceItem } from './evidenceFactory.js';
import cheerio from 'cheerio';
import { analyzeSchemaInventory } from './SchemaEvidenceValidator.js';

const COLLECTOR = 'HtmlEvidenceValidator';
const COLLECTOR_VERSION = '2.0.0';

export function validateH1(snapshot: AuditSnapshot): EvidenceItem {
    const html = (snapshot.html || '').toString();
    let texts: string[] = [];
    try {
        const $ = (cheerio as any).load ? (cheerio as any).load(html) : cheerio.load(html);
        const h1s = $('h1');
        h1s.each((i: number, el: any) => texts.push($(el).text().trim()));
    } catch (err) {
        // fallback simple regex extraction when cheerio is unavailable in test environment
        const matches = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/ig)];
        texts = matches.map(m => m[1].replace(/<[^>]*>/g, '').trim());
    }
    const targetUrl = (snapshot as any).url || (snapshot as any).sourceUrl || null;
    return createEvidenceItem({
        type: 'HTML',
        source: 'rendered_dom',
        targetUrl,
        collector: COLLECTOR,
        collectorVersion: COLLECTOR_VERSION,
        selector: 'h1',
        result: {
            count: texts.length,
            texts,
            totalTextLength: texts.reduce((s, t) => s + t.length, 0),
        },
        status: texts.length > 0 ? 'VALID' : 'NO_EVIDENCE',
    }) as any as import('./types.js').EvidenceItem;
}

// Delegates to SchemaEvidenceValidator to avoid duplicate schema parsing
export function validateStructuredData(snapshot: AuditSnapshot): EvidenceItem {
    const schemaEvidence = analyzeSchemaInventory(snapshot as any);
    const targetUrl = (snapshot as any).url || (snapshot as any).sourceUrl || null;
    const invRes = schemaEvidence && schemaEvidence.result && typeof schemaEvidence.result === 'object'
        ? (schemaEvidence.result as Record<string, unknown>)
        : {};
    const entities = Array.isArray(invRes.entities) ? (invRes.entities as string[]) : [];

    return createEvidenceItem({
        type: 'Schema',
        source: 'schema_parser',
        targetUrl,
        collector: COLLECTOR,
        collectorVersion: COLLECTOR_VERSION,
        result: schemaEvidence,
        status: entities.length > 0 ? 'VALID' : 'NO_EVIDENCE',
    }) as any as import('./types.js').EvidenceItem;
}

export default { validateH1, validateStructuredData };
