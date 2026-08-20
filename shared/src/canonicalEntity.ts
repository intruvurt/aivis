/**
 * Canonical Entity Identity
 *
 * Single source of truth for entity identity across the entire AiVIS pipeline.
 * Every downstream stage — query generation, citation matching, scoring, UI labels —
 * consumes this record. No service may independently derive or guess entity identity.
 *
 * Design principles:
 * 1. One entityId per real-world entity. All spelling/spacing variants map here.
 * 2. Immutable provenance: every alias carries its source, confidence, and timestamps.
 * 3. Normalized name is the join key for fuzzy matching.
 * 4. The entity_type enum is the single canonical set — no per-service overrides.
 */

// ── Canonical entity type enum ──
// Every entity in the system must be one of these types.
// No service may define its own entity_type values.
export type CanonicalEntityType =
    | 'organization'
    | 'product'
    | 'person'
    | 'software_application'
    | 'website'
    | 'local_business'
    | 'concept';

// ── Entity alias with full provenance ──
export interface EntityAlias {
    /** The surface form (e.g. "Ai VIS", "AI VIS", "aivis") */
    alias: string;
    /** Normalized lowercase trimmed form for matching */
    normalized: string;
    /** Where this alias was observed */
    source: EntityAliasSource;
    /** Confidence that this alias refers to the same entity (0-1) */
    confidence: number;
    /** First time this alias was seen */
    firstSeen: string;
    /** Most recent time this alias was seen */
    lastSeen: string;
    /** Number of times observed across all sources */
    mentionCount: number;
}

export type EntityAliasSource =
    | 'schema_jsonld'
    | 'schema_sameas'
    | 'og_tags'
    | 'meta_tags'
    | 'page_title'
    | 'page_content'
    | 'crawl_extraction'
    | 'serp_result'
    | 'knowledge_graph'
    | 'user_input'
    | 'manual'
    | 'broken_form';

// ── Canonical entity identity ──
export interface CanonicalEntityIdentity {
    /** Immutable unique identifier: "eid-{sha256_12}" */
    entityId: string;
    /** Display name — the most authoritative public-facing name */
    displayName: string;
    /** Normalized name — lowercase, trimmed, punctuation-stripped. Join key for matching. */
    normalized: string;
    /** All known aliases with provenance */
    aliases: EntityAlias[];
    /** Canonical entity type */
    entityType: CanonicalEntityType;
    /** Primary domain (e.g. "aivis.biz") */
    primaryDomain: string;
    /** Product/service names associated with this entity */
    productNames: string[];
    /** External identity links (sameAs) */
    sameAs: string[];
    /** Evidence IDs that support this identity record */
    evidenceIds: string[];
    /** Overall confidence in this identity resolution (0-1) */
    confidence: number;
    /** When this record was created */
    createdAt: string;
    /** When this record was last updated */
    updatedAt: string;
    /** SHA-256 hash of the canonical definition for integrity verification */
    definitionHash: string;
}

// ── Input for creating/resolving an entity ──
export interface EntityResolutionInput {
    /** Raw name from source (may be misspelled, partial, etc.) */
    rawName: string;
    /** Where this name came from */
    source: EntityAliasSource;
    /** Additional context (e.g. surrounding text, URL) */
    context?: string;
    /** Domain where this name was observed */
    domain?: string;
    /** Entity type hint (may be overridden by resolution) */
    entityTypeHint?: CanonicalEntityType;
}

// ── Result of entity resolution ──
export interface EntityResolutionResult {
    /** Whether an existing canonical entity was found or a new one was created */
    action: 'matched' | 'created' | 'merged';
    /** The canonical entity identity */
    entity: CanonicalEntityIdentity;
    /** How the match was made */
    method: 'exact_normalized' | 'exact_alias' | 'fuzzy' | 'semantic' | 'new';
    /** Confidence in the resolution (0-1) */
    confidence: number;
    /** If merged, which entities were combined */
    mergedEntityIds?: string[];
}

// ── Helper: generate entityId from primary name + domain ──
export function generateEntityId(displayName: string, domain: string): string {
    // Deterministic: same inputs always produce same ID
    const key = `${displayName.toLowerCase().trim()}|${domain.toLowerCase().trim()}`;
    // Use a simple hash for now — the full SHA-256 is computed at persistence time
    let hash = 0;
    for (let i = 0; i < key.length; i++) {
        const char = key.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash; // Convert to 32-bit integer
    }
    return `eid-${Math.abs(hash).toString(36).padStart(12, '0')}`;
}

// ── Helper: normalize a name for matching ──
export function normalizeEntityName(name: string): string {
    return name
        .toLowerCase()
        .trim()
        .replace(/['']/g, "'")
        .replace(/[^a-z0-9\s'-]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

// ── Helper: detect broken/variant forms of a name ──
export function detectBrokenForms(name: string): string[] {
    const normalized = normalizeEntityName(name);
    const words = normalized.split(' ').filter(w => w.length > 0);
    const forms: string[] = [];

    if (words.length <= 1) return forms;

    // Space-separated → concatenated: "ai vis" → "aivis"
    forms.push(words.join(''));

    // Concatenated → space-separated: "aivis" → "ai vis" (if > 4 chars)
    if (normalized.length > 4 && !normalized.includes(' ')) {
        // Try splitting at common boundaries
        for (let i = 2; i < normalized.length - 1; i++) {
            forms.push(`${normalized.slice(0, i)} ${normalized.slice(i)}`);
        }
    }

    // Case variants are handled by normalization, but add explicit mixed-case
    forms.push(words.map((w, i) => i === 0 ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(' '));
    forms.push(words.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' '));

    return [...new Set(forms)].filter(f => f !== normalized);
}
