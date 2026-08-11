/**
 * Duplicate detection for agent memory.
 *
 * Deliberately NOT text-similarity alone. Uses multi-factor matching:
 *   - semantic similarity (token overlap / normalized text distance)
 *   - entity overlap (shared entities/concepts)
 *   - file references (shared codebase artifacts)
 *   - timestamps (proximity suggests same incident)
 *   - project relationship (same scope)
 *   - outcome similarity (same status/severity)
 *
 * A high combined score with a strong relationship signal (e.g. same incident,
 * same entity, supersedes) triggers a merge or supersede action.
 */
import type { ActiveMemory, ActiveMemoryInput, DuplicateMatch } from './types.js';

const ENTITY_WEIGHT = 0.3;
const FILE_WEIGHT = 0.25;
const SEMANTIC_WEIGHT = 0.2;
const SCOPE_WEIGHT = 0.15;
const TIME_WEIGHT = 0.1;

/** Tokenize text into a normalized set of significant tokens. */
function tokenize(text: string): Set<string> {
    const stop = new Set([
        'the', 'a', 'an', 'and', 'or', 'but', 'of', 'to', 'in', 'on', 'for', 'with',
        'is', 'are', 'was', 'were', 'be', 'been', 'it', 'this', 'that', 'as', 'at',
        'by', 'from', 'has', 'have', 'had', 'not', 'no', 'so', 'if', 'then', 'than',
        'too', 'very', 'can', 'will', 'just', 'should', 'would', 'could', 'may',
    ]);
    return new Set(
        String(text || '')
            .toLowerCase()
            .replace(/[^a-z0-9\s_]/g, ' ')
            .split(/\s+/)
            .filter((t) => t.length > 2 && !stop.has(t))
    );
}

/** Jaccard similarity between two token sets. */
function jaccard(a: Set<string>, b: Set<string>): number {
    if (a.size === 0 && b.size === 0) return 0;
    let inter = 0;
    for (const t of a) if (b.has(t)) inter++;
    const union = a.size + b.size - inter;
    return union === 0 ? 0 : inter / union;
}

function overlapRatio(a: string[], b: string[]): number {
    if (a.length === 0 || b.length === 0) return 0;
    const setB = new Set(b);
    const inter = a.filter((x) => setB.has(x)).length;
    return inter / Math.max(a.length, b.length);
}

function factsText(memory: ActiveMemory | ActiveMemoryInput): string {
    const facts = Array.isArray(memory.facts) ? memory.facts : [];
    return facts.map((f) => (typeof f === 'string' ? f : f.text)).join(' ');
}

/**
 * Compute a multi-factor similarity score between two memories.
 * Returns 0..1 and the relationship signal.
 */
export function computeSimilarity(
    a: ActiveMemory | ActiveMemoryInput,
    b: ActiveMemory | ActiveMemoryInput,
    opts: { now?: Date } = {}
): { similarity: number; relationship: string; signals: string[] } {
    const signals: string[] = [];

    // Entity overlap
    const entitiesA = a.entities ?? [];
    const entitiesB = b.entities ?? [];
    const entityOverlap = overlapRatio(entitiesA, entitiesB);
    if (entityOverlap > 0.3) signals.push('entity_overlap');

    // File reference overlap
    const filesA = a.fileRefs ?? [];
    const filesB = b.fileRefs ?? [];
    const fileOverlap = overlapRatio(filesA, filesB);
    if (fileOverlap > 0.3) signals.push('file_overlap');

    // Semantic similarity of facts
    const semantic = jaccard(tokenize(factsText(a)), tokenize(factsText(b)));
    if (semantic > 0.4) signals.push('semantic_similarity');

    // Scope relationship
    const scopeMatch = (a.scope ?? 'general') === (b.scope ?? 'general') ? 1 : 0;
    if (scopeMatch) signals.push('same_scope');

    // Time proximity (same incident)
    let timeProximity = 0;
    const aTime = 'createdAt' in a ? new Date((a as ActiveMemory).createdAt).getTime() : null;
    const bTime = 'createdAt' in b ? new Date((b as ActiveMemory).createdAt).getTime() : null;
    if (aTime && bTime) {
        const hours = Math.abs(aTime - bTime) / 3_600_000;
        timeProximity = hours <= 24 ? 1 : hours <= 72 ? 0.6 : hours <= 168 ? 0.3 : 0;
        if (timeProximity > 0.6) signals.push('same_incident_time');
    }

    const similarity =
        entityOverlap * ENTITY_WEIGHT +
        fileOverlap * FILE_WEIGHT +
        semantic * SEMANTIC_WEIGHT +
        scopeMatch * SCOPE_WEIGHT +
        timeProximity * TIME_WEIGHT;

    // Relationship classification
    let relationship = 'related';
    if (entityOverlap > 0.6 && fileOverlap > 0.6) relationship = 'same_entity';
    else if (timeProximity > 0.6 && semantic > 0.3) relationship = 'same_incident';
    else if (semantic > 0.7) relationship = 'supersedes';
    else if (similarity > 0.5) relationship = 'related';

    return { similarity: Math.max(0, Math.min(1, similarity)), relationship, signals };
}

/**
 * Find duplicate candidates for a new memory against existing active memories.
 * Returns matches above a threshold, sorted by similarity.
 */
export function findDuplicates(
    candidate: ActiveMemoryInput,
    existing: ActiveMemory[],
    threshold = 0.45
): DuplicateMatch[] {
    const matches: DuplicateMatch[] = [];
    for (const mem of existing) {
        if (mem.status !== 'active') continue;
        const { similarity, relationship, signals } = computeSimilarity(candidate, mem);
        if (similarity >= threshold) {
            matches.push({ memoryId: mem.id, similarity, relationship, signals });
        }
    }
    return matches.sort((a, b) => b.similarity - a.similarity);
}