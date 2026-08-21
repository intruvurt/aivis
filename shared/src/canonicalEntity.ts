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
    // Deterministic: normalize first, same inputs always produce same ID
    const normalizedName = normalizeEntityName(displayName);
    const normalizedDomain = domain.toLowerCase().trim();
    const key = `${normalizedName}|${normalizedDomain}`;
    let hash = 0;
    for (let i = 0; i < key.length; i++) {
        const char = key.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash;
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

    // Multi-word → concatenated: "ai vis" → "aivis"
    if (words.length > 1) {
        forms.push(words.join(''));
    }

    // Concatenated → space-separated: "aivis" → "ai vis" (if > 4 chars, single word)
    if (normalized.length > 4 && !normalized.includes(' ')) {
        for (let i = 2; i < normalized.length - 1; i++) {
            forms.push(`${normalized.slice(0, i)} ${normalized.slice(i)}`);
        }
    }

    // Mixed-case variants (only for multi-word)
    if (words.length > 1) {
        forms.push(words.map((w, i) => i === 0 ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(' '));
        forms.push(words.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' '));
    }

    return [...new Set(forms)].filter(f => f !== normalized);
}

// ── Pipeline propagation types ────────────────────────────────────────────────

/**
 * Entity match result from citation testing.
 * Records exactly how an entity was identified in a model response.
 * Only 'exact' or 'verified_alias' matches can become 'cited'.
 * 'ambiguous' must stay visible as unresolved and must not improve citation score.
 */
export type EntityMatchRule =
    | 'exact'          // Exact normalized name match
    | 'verified_alias' // Matched a known alias with provenance
    | 'ambiguous'      // Similar text without verified alias evidence
    | 'no_match';      // No entity detected

export interface CanonicalEntityMatch {
    /** The canonical entity ID that was matched */
    canonicalEntityId: string | null;
    /** The specific alias or name form that matched */
    matchedAlias: string | null;
    /** How the match was determined */
    matchRule: EntityMatchRule;
    /** Evidence IDs supporting this match (alias provenance, crawl artifacts) */
    matchEvidenceIds: string[];
    /** Confidence in this match (0-1) */
    matchConfidence: number;
}

/**
 * Complete model-result record for pipeline propagation.
 * Every model citation result must carry these fields.
 */
export interface ModelResultRecord {
    /** Canonical entity match information */
    entityMatch: CanonicalEntityMatch;
    /** Canonical intent classification */
    canonicalIntent: string | null;  // CanonicalIntent from canonicalIntent.ts
    /** Original legacy intent value before normalization */
    legacyIntent: string | null;
    /** The query that was tested */
    query: string;
    /** Which platform/model produced this result */
    platform: string;
    /** Whether the entity was detected in the response */
    mentioned: boolean;
    /** Raw excerpt where entity was detected */
    excerpt?: string;
    /** Position in response (1-indexed) */
    position?: number;
    /** Citation URLs found in the response */
    citationUrls?: string[];
    /** Timestamp of the test */
    testedAt: string;
}

/**
 * Build a CanonicalEntityMatch from pattern matching results.
 */
export function buildEntityMatch(opts: {
    canonicalEntityId: string | null;
    matchedPattern?: string;
    isVerifiedAlias?: boolean;
    aliasEvidenceIds?: string[];
    matchConfidence?: number;
}): CanonicalEntityMatch {
    const { canonicalEntityId, matchedPattern, isVerifiedAlias, aliasEvidenceIds, matchConfidence } = opts;

    if (!canonicalEntityId) {
        return {
            canonicalEntityId: null,
            matchedAlias: null,
            matchRule: 'no_match',
            matchEvidenceIds: [],
            matchConfidence: 0,
        };
    }

    if (!matchedPattern) {
        return {
            canonicalEntityId,
            matchedAlias: null,
            matchRule: 'no_match',
            matchEvidenceIds: [],
            matchConfidence: 0,
        };
    }

    // Exact match: the pattern matches the canonical normalized name
    const normalizedCanonical = canonicalEntityId; // caller ensures canonical
    const isExact = matchedPattern.toLowerCase().trim() === normalizedCanonical;

    return {
        canonicalEntityId,
        matchedAlias: matchedPattern,
        matchRule: isVerifiedAlias ? 'verified_alias' : (isExact ? 'exact' : 'ambiguous'),
        matchEvidenceIds: aliasEvidenceIds ?? [],
        matchConfidence: matchConfidence ?? (isVerifiedAlias ? 0.95 : isExact ? 1.0 : 0.5),
    };
}

/**
 * Check if a citation match should count as 'cited'.
 * Only 'exact' or 'verified_alias' matches qualify.
 * 'ambiguous' must remain unresolved.
 */
export function isCitableMatch(match: CanonicalEntityMatch): boolean {
    return match.matchRule === 'exact' || match.matchRule === 'verified_alias';
}
