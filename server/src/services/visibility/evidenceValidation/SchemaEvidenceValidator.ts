import type { AuditSnapshot } from '../aiPipeline/types.js';
import { createEvidenceItem } from './evidenceFactory.js';
import type { EvidenceItem } from './types.js';

const COLLECTOR = 'SchemaEvidenceValidator';
const COLLECTOR_VERSION = '2.0.0';

export const SchemaEntityTypes = [
    'Organization',
    'SoftwareApplication',
    'WebApplication',
    'Product',
    'Service',
    'Person',
    'Article',
    'BlogPosting',
    'WebSite',
    'WebPage',
    'FAQPage',
    'HowTo',
] as const;

export type SchemaEntityType = typeof SchemaEntityTypes[number];

export interface SchemaRelationship {
    sourceEntity: string;
    relation: 'publisher' | 'author' | 'brand' | 'provider' | 'about' | 'mainEntity';
    targetEntity: string;
    valid: boolean;
}

export interface SchemaInventory {
    entities: string[];
    entityCount: number;
    validJsonLdBlocks: number;
    invalidJsonLdBlocks: number;
    scriptsDetected: number;
    jsonLdValid: boolean;
}

export interface SchemaEntityEvidence {
    entity: string;
    found: boolean;
    inventory: SchemaInventory;
    relationships: SchemaRelationship[];
    score: number | null;
    evidenceVersion: string;
}

const TARGET_TYPES = SchemaEntityTypes as unknown as string[];

function hasType(node: any, type: string) {
    if (!node) return false;
    const v = node['@type'];
    if (Array.isArray(v)) return v.includes(type);
    return v === type;
}

function walkSchema(node: any): any[] {
    if (node == null) return [];
    if (Array.isArray(node)) return node.flatMap(n => walkSchema(n));
    if (typeof node === 'object') {
        const out: any[] = [node];
        if (node['@graph']) out.push(...walkSchema(node['@graph']));
        // also traverse properties that are objects/arrays
        for (const k of Object.keys(node)) {
            const v = node[k];
            if (v && (typeof v === 'object')) out.push(...walkSchema(v));
        }
        return out;
    }
    return [];
}

export function analyzeSchemaInventory(snapshot: AuditSnapshot): EvidenceItem {
    const html = (snapshot.html || '').toString();
    const matches = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/ig)];
    const entitiesFound = new Set<string>();
    let jsonLdValid = true;
    let scriptsDetected = matches.length;
    let validJsonLdBlocks = 0;
    let invalidJsonLdBlocks = 0;

    for (const m of matches) {
        try {
            const parsed = JSON.parse(m[1]);
            validJsonLdBlocks += 1;
            const nodes = walkSchema(parsed);
            for (const n of nodes) {
                const t = n && n['@type'];
                if (!t) continue;
                if (Array.isArray(t)) t.forEach((x: string) => entitiesFound.add(String(x)));
                else entitiesFound.add(String(t));
            }
        } catch (e) {
            invalidJsonLdBlocks += 1;
            jsonLdValid = false;
        }
    }

    const entities = Array.from(entitiesFound);
    const missing = TARGET_TYPES.filter(t => !entitiesFound.has(t));
    // relationship extraction: look for common relations like publisher, author
    const relationships: SchemaRelationship[] = [];

    for (const m of matches) {
        try {
            const parsed = JSON.parse(m[1]);
            const nodes = walkSchema(parsed);
            for (const n of nodes) {
                const types = n && n['@type'] ? (Array.isArray(n['@type']) ? n['@type'] : [n['@type']]) : [];
                for (const t of types) {
                    // publisher relationship
                    if (n.publisher) {
                        const targetType = Array.isArray(n.publisher['@type']) ? n.publisher['@type'][0] : n.publisher['@type'] || 'Unknown';
                        relationships.push({ sourceEntity: String(t), relation: 'publisher', targetEntity: String(targetType), valid: !!targetType });
                    }
                    // author relationship
                    if (n.author) {
                        const targetType = Array.isArray(n.author['@type']) ? n.author['@type'][0] : n.author['@type'] || 'Unknown';
                        relationships.push({ sourceEntity: String(t), relation: 'author', targetEntity: String(targetType), valid: !!targetType });
                    }
                    // applicationCategory presence for SoftwareApplication
                    if (String(t) === 'SoftwareApplication') {
                        const hasCategory = Boolean(n.applicationCategory || n.softwareVersion || n.operatingSystem);
                        relationships.push({ sourceEntity: 'SoftwareApplication', relation: 'about', targetEntity: hasCategory ? 'present' : 'missing', valid: hasCategory });
                    }
                }
            }
        } catch (e) {
            // ignore parse errors already handled above
        }
    }

    // simple scoring heuristics per entity type
    const scores: Record<string, { score: number; max: number; reason?: string }> = {};
    for (const t of TARGET_TYPES) {
        let max = 20;
        let score = 0;
        if (entitiesFound.has(t)) {
            score += 10; // presence
            // award relationship/context points
            if (t === 'SoftwareApplication') {
                // category/context heuristic: prefer an 'about' or 'provider' relation indicating app metadata
                const rel = relationships.find(r => r.sourceEntity === 'SoftwareApplication' && (r.relation === 'about' || r.relation === 'provider'));
                if (rel && rel.valid) score += 10; else score += 5; // partial credit
            } else if (t === 'Organization') {
                score += 10; // org presence is high value
            } else {
                score += 8;
            }
        } else {
            score = 0;
        }
        scores[t] = { score, max };
    }

    const totalScore = Object.values(scores).reduce((s, v) => s + v.score, 0);
    const totalMax = Object.values(scores).reduce((s, v) => s + v.max, 0);
    const inventory: SchemaInventory = {
        entities,
        entityCount: entities.length,
        validJsonLdBlocks,
        invalidJsonLdBlocks,
        scriptsDetected,
        jsonLdValid,
    };

    return createEvidenceItem({
        type: 'Schema',
        source: 'schema_parser',
        targetUrl: (snapshot as any).url || (snapshot as any).sourceUrl || null,
        collector: 'SchemaEvidenceValidator',
        collectorVersion: '2.0.0',
        result: {
            finding: 'schema_entity_inventory',
            entities,
            missing,
            relationships,
            scores,
            summary: {
                scriptsDetected,
                jsonLdValid,
                validJsonLdBlocks,
                invalidJsonLdBlocks,
                totalScore,
                totalMax,
                readinessPct: totalMax > 0 ? Math.round((totalScore / totalMax) * 100) : 0,
                parserVersion: 'schema-v2',
                // compatibility map for older call sites that expect a simple string result per-entity
                simpleFindingKeywords: Object.fromEntries(TARGET_TYPES.map(t => [t.toLowerCase(), entities.includes(t) ? `${t.toLowerCase()}_schema_found` : `${t.toLowerCase()}_schema_missing`]))
            },
            inventory,
        },
        status: entities.length > 0 ? 'VALID' : 'NO_EVIDENCE',
    }) as any as EvidenceItem;
}

export function findOrganizationSchema(snapshot: AuditSnapshot): EvidenceItem {
    return findEntitySchema(snapshot, 'Organization');
}

export function findEntitySchema(snapshot: AuditSnapshot, entityType: string): EvidenceItem {
    /**
     * Finds and validates a schema entity inside JSON-LD markup.
     *
     * Supports:
     * - @graph structures
     * - @type arrays
     * - nested schema relationships
     *
     * Does not infer missing entities. Results are based only on collected page evidence.
     */
    const inventoryItem = analyzeSchemaInventory(snapshot);
    const invRes = (inventoryItem.result as any) || {};
    const inventory = (invRes.inventory as SchemaInventory) ?? (invRes.inventory ?? null);
    const entities = (inventory && (inventory.entities as string[])) ?? (invRes.entities as string[]) ?? [];
    const found = entities.includes(entityType);
    const filteredRelationships = (invRes.relationships as SchemaRelationship[]) ? (invRes.relationships as SchemaRelationship[]).filter((r: SchemaRelationship) => r.sourceEntity === entityType) : [];
    const score = (invRes.scores && (invRes.scores as any)[entityType]) || null;

    const evidence: SchemaEntityEvidence = {
        entity: entityType,
        found,
        inventory: inventory ?? { entities, entityCount: entities.length, validJsonLdBlocks: 0, invalidJsonLdBlocks: 0, scriptsDetected: invRes.summary ? invRes.summary.scriptsDetected ?? 0 : 0, jsonLdValid: invRes.summary ? Boolean(invRes.summary.jsonLdValid) : true },
        relationships: filteredRelationships,
        score: typeof score === 'number' ? score : null,
        evidenceVersion: 'schema-v2',
    };

    const targetUrl = (snapshot as any).url || (snapshot as any).sourceUrl || null;

    const base = createEvidenceItem({
        type: 'Schema',
        source: 'schema_parser',
        targetUrl,
        collector: inventoryItem.collector ?? COLLECTOR,
        collectorVersion: inventoryItem.collectorVersion ?? COLLECTOR_VERSION,
        result: {
            // backward-compatible finding id
            finding: found ? `${entityType.toLowerCase()}_schema_found` : `${entityType.toLowerCase()}_schema_missing`,
            entity: entityType,
            found,
            inventory: evidence.inventory,
            relationships: evidence.relationships,
            score: evidence.score,
            evidenceVersion: evidence.evidenceVersion,
        },
        status: found ? 'VALID' : 'NO_EVIDENCE',
    });

    // preserve inventory id/hash when available (best-effort compatibility)
    if (inventoryItem && inventoryItem.id && inventoryItem.hash) {
        base.id = inventoryItem.id;
        base.hash = inventoryItem.hash;
    }

    return base;
}

export function schemaFindingKeywordForEntity(entityType: string, inventoryResult: any): string {
    const entities = inventoryResult && inventoryResult.entities ? inventoryResult.entities as string[] : [];
    const found = entities.includes(entityType);
    return found ? `${entityType.toLowerCase()}_schema_found` : `${entityType.toLowerCase()}_schema_missing`;
}

export default { analyzeSchemaInventory, findOrganizationSchema, findEntitySchema };
