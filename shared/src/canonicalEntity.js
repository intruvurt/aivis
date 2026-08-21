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
// ── Helper: generate entityId from primary name + domain ──
export function generateEntityId(displayName, domain) {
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
export function normalizeEntityName(name) {
    return name
        .toLowerCase()
        .trim()
        .replace(/['']/g, "'")
        .replace(/[^a-z0-9\s'-]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}
// ── Helper: detect broken/variant forms of a name ──
export function detectBrokenForms(name) {
    const normalized = normalizeEntityName(name);
    const words = normalized.split(' ').filter(w => w.length > 0);
    const forms = [];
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
/**
 * Build a CanonicalEntityMatch from pattern matching results.
 */
export function buildEntityMatch(opts) {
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
export function isCitableMatch(match) {
    return match.matchRule === 'exact' || match.matchRule === 'verified_alias';
}
