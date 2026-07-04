/**
 * entityResolutionService.ts
 *
 * Three-layer hybrid entity resolution:
 *   1. Exact   — primary_name + entity_type exact match OR alias JSONB search
 *   2. Fuzzy   — Jaro-Winkler similarity ≥ 0.92 on normalized primary_name
 *   3. Semantic — embedding cosine similarity ≥ 0.88 (best-effort, degrades gracefully)
 *
 * Builds on entity_registry (from entityResolution.ts schema) and embeddingService.ts.
 * Does NOT mutate deterministic scores (no-drift law).
 */

import { generateCanonicalId } from './entityResolution.js';
import { embedText } from './embeddingService.js';
import { getPool } from './postgresql.js';

// ─── Types ─────────────────────────────────────────────────────────────────────

export type ResolutionMethod = 'exact_name' | 'exact_alias' | 'fuzzy' | 'semantic' | 'none';

export interface ResolutionResult {
    canonical_id: string | null;
    confidence: number;
    method: ResolutionMethod;
    matched_name: string | null;
}

export interface EntityCandidate {
    name: string;
    entity_type: string;
    description?: string;
}

// ─── Constants ─────────────────────────────────────────────────────────────────

const FUZZY_THRESHOLD = 0.92;
const SEMANTIC_THRESHOLD = 0.88;

// ─── Jaro-Winkler ──────────────────────────────────────────────────────────────

function jaro(a: string, b: string): number {
    if (a === b) return 1;
    if (!a.length || !b.length) return 0;
    const matchDist = Math.floor(Math.max(a.length, b.length) / 2) - 1;
    const aMatches = new Uint8Array(a.length);
    const bMatches = new Uint8Array(b.length);
    let matches = 0;
    let transpositions = 0;

    for (let i = 0; i < a.length; i++) {
        const lo = Math.max(0, i - matchDist);
        const hi = Math.min(b.length - 1, i + matchDist);
        for (let j = lo; j <= hi; j++) {
            if (bMatches[j] || a[i] !== b[j]) continue;
            aMatches[i] = 1;
            bMatches[j] = 1;
            matches++;
            break;
        }
    }
    if (!matches) return 0;

    let k = 0;
    for (let i = 0; i < a.length; i++) {
        if (!aMatches[i]) continue;
        while (!bMatches[k]) k++;
        if (a[i] !== b[k]) transpositions++;
        k++;
    }
    return (matches / a.length + matches / b.length + (matches - transpositions / 2) / matches) / 3;
}

function jaroWinkler(a: string, b: string, p = 0.1): number {
    const j = jaro(a, b);
    let prefix = 0;
    for (let i = 0; i < Math.min(4, a.length, b.length); i++) {
        if (a[i] === b[i]) prefix++;
        else break;
    }
    return j + prefix * p * (1 - j);
}

function normalize(s: string): string {
    return s.toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
}

// ─── Cosine similarity ─────────────────────────────────────────────────────────

function cosineSimilarity(a: number[], b: number[]): number {
    if (a.length !== b.length) return 0;
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < a.length; i++) {
        dot += a[i] * b[i];
        na += a[i] * a[i];
        nb += b[i] * b[i];
    }
    const denom = Math.sqrt(na) * Math.sqrt(nb);
    return denom < 1e-9 ? 0 : dot / denom;
}

// ─── Layer 1: Exact ────────────────────────────────────────────────────────────

async function resolveExact(candidate: EntityCandidate): Promise<ResolutionResult> {
    const pool = getPool();
    const normName = normalize(candidate.name);

    // Exact primary_name + entity_type match
    try {
        // First attempt: exact equality on trimmed lowercase (fast path)
        const { rows } = await pool.query(
            `SELECT canonical_id, primary_name
             FROM entity_registry
             WHERE lower(trim(primary_name)) = $1
               AND entity_type = $2
             LIMIT 1`,
            [normName, candidate.entity_type],
        );
        if (rows[0]) {
            return {
                canonical_id: rows[0].canonical_id,
                confidence: 0.99,
                method: 'exact_name',
                matched_name: rows[0].primary_name,
            };
        }

        // Robust alias/primary normalization: fetch a small candidate set and normalize in JS
        // 1) Look for primary names that start similarly (covers punctuation/formatting differences)
        const prefix = normName.slice(0, 12);
        const candRes = await pool.query(
            `SELECT canonical_id, primary_name, aliases
             FROM entity_registry
             WHERE entity_type = $1
               AND lower(primary_name) LIKE $2
             LIMIT 50`,
            [candidate.entity_type, `${prefix}%`],
        );

        for (const r of candRes.rows) {
            const dbName = String(r.primary_name || '').toLowerCase().trim();
            // normalize DB value using same JS normalization rules
            const normalizedDb = normalize(dbName);
            if (normalizedDb === normName) {
                return {
                    canonical_id: r.canonical_id,
                    confidence: 0.98,
                    method: 'exact_name',
                    matched_name: r.primary_name,
                };
            }
            // check aliases array if present (jsonb)
            try {
                if (r.aliases && Array.isArray(r.aliases)) {
                    for (const a of r.aliases) {
                        const aliasText = String((a && (a.alias || a)) || '').toLowerCase().trim();
                        if (!aliasText) continue;
                        const normalizedAlias = normalize(aliasText);
                        if (normalizedAlias === normName) {
                            return {
                                canonical_id: r.canonical_id,
                                confidence: 0.97,
                                method: 'exact_alias',
                                matched_name: r.primary_name,
                            };
                        }
                    }
                }
            } catch (e) {
                // if aliases field shape is unexpected, ignore and continue
            }
        }
    } catch (err: any) {
        // 42P01 = table not found; expected on envs without entity_registry. Log anything else.
        if (err?.code !== '42P01') {
            console.warn('[entityResolution] resolveExact error:', err?.message ?? err);
        }
    }

    return { canonical_id: null, confidence: 0, method: 'none', matched_name: null };
}

// ─── Layer 2: Fuzzy ────────────────────────────────────────────────────────────

async function resolveFuzzy(candidate: EntityCandidate): Promise<ResolutionResult> {
    const pool = getPool();
    const normName = normalize(candidate.name);

    let rows: Array<{ canonical_id: string; primary_name: string }> = [];
    try {
        const result = await pool.query<{ canonical_id: string; primary_name: string }>(
            `SELECT canonical_id, primary_name
             FROM entity_registry
             WHERE entity_type = $1
             ORDER BY created_at DESC
             LIMIT 1000`,
            [candidate.entity_type],
        );
        rows = result.rows;
        if (rows.length === 1000) {
            console.warn(`[entityResolution] resolveFuzzy: hit 1000-row cap for entity_type='${candidate.entity_type}' — older entities will not be matched`);
        }
    } catch (err: any) {
        if (err?.code !== '42P01') {
            console.warn('[entityResolution] resolveFuzzy error:', err?.message ?? err);
        }
        return { canonical_id: null, confidence: 0, method: 'none', matched_name: null };
    }

    let best: ResolutionResult = { canonical_id: null, confidence: 0, method: 'none', matched_name: null };
    for (const row of rows) {
        const sim = jaroWinkler(normName, normalize(row.primary_name));
        if (sim >= FUZZY_THRESHOLD && sim > best.confidence) {
            best = { canonical_id: row.canonical_id, confidence: sim, method: 'fuzzy', matched_name: row.primary_name };
        }
    }
    return best;
}

// ─── Layer 3: Semantic ─────────────────────────────────────────────────────────

// In-process embedding cache so repeated calls in the same request don't re-embed
const embeddingCache = new Map<string, number[]>();

async function resolveSemantic(candidate: EntityCandidate): Promise<ResolutionResult> {
    const pool = getPool();
    const queryText = candidate.description
        ? `${candidate.name}: ${candidate.description}`
        : candidate.name;

    let queryEmbedding: number[];
    try {
        const cached = embeddingCache.get(queryText);
        if (cached) {
            queryEmbedding = cached;
        } else {
            const result = await embedText(queryText);
            queryEmbedding = result.embedding;
            embeddingCache.set(queryText, queryEmbedding);
            if (embeddingCache.size > 500) {
                const firstKey = embeddingCache.keys().next().value;
                if (firstKey !== undefined) embeddingCache.delete(firstKey);
            }
        }
    } catch (err: any) {
        console.warn('[entityResolution] resolveSemantic embed error:', err?.message ?? err);
        return { canonical_id: null, confidence: 0, method: 'none', matched_name: null };
    }

    // Use entities table (Entity OS) which has description for semantic comparison.
    // Fall back gracefully if the table or columns don't exist.
    let rows: Array<{ id: string; name: string; description: string | null }> = [];
    try {
        const result = await pool.query<{ id: string; name: string; description: string | null }>(
            `SELECT id, name, description
             FROM entities
             WHERE description IS NOT NULL
               AND entity_type = $1
             ORDER BY created_at DESC
             LIMIT 200`,
            [candidate.entity_type],
        );
        rows = result.rows;
    } catch (err: any) {
        if (err?.code !== '42P01') {
            console.warn('[entityResolution] resolveSemantic DB error:', err?.message ?? err);
        }
        return { canonical_id: null, confidence: 0, method: 'none', matched_name: null };
    }

    let best: ResolutionResult = { canonical_id: null, confidence: 0, method: 'none', matched_name: null };
    for (const row of rows) {
        if (!row.description) continue;
        const rowText = `${row.name}: ${row.description}`;
        let rowEmbedding: number[];
        try {
            const cached = embeddingCache.get(rowText);
            if (cached) {
                rowEmbedding = cached;
            } else {
                const result = await embedText(rowText);
                rowEmbedding = result.embedding;
                embeddingCache.set(rowText, rowEmbedding);
                // Evict oldest entry when cache exceeds 500 entries
                if (embeddingCache.size > 500) {
                    const firstKey = embeddingCache.keys().next().value;
                    if (firstKey !== undefined) embeddingCache.delete(firstKey);
                }
            }
        } catch {
            continue;
        }
        const sim = cosineSimilarity(queryEmbedding, rowEmbedding);
        if (sim >= SEMANTIC_THRESHOLD && sim > best.confidence) {
            best = { canonical_id: row.id, confidence: sim, method: 'semantic', matched_name: row.name };
        }
    }
    return best;
}

// ─── Public API ────────────────────────────────────────────────────────────────

/**
 * Resolve an entity candidate using exact → fuzzy → semantic pipeline.
 * Returns the first match above threshold, or a 'none' result if unresolved.
 */
export async function resolveEntityCandidate(candidate: EntityCandidate): Promise<ResolutionResult> {
    const exact = await resolveExact(candidate);
    if (exact.canonical_id) return exact;

    const fuzzy = await resolveFuzzy(candidate);
    if (fuzzy.canonical_id) return fuzzy;

    return resolveSemantic(candidate);
}

/**
 * Generate a canonical ID for a new entity without DB lookup.
 * Callers that need to persist the entity should insert into entity_registry
 * using ENTITY_REGISTRY_SCHEMA from entityResolution.ts.
 */
export function deriveCanonicalId(name: string, entityType: string): string {
    return generateCanonicalId(name, entityType);
}
