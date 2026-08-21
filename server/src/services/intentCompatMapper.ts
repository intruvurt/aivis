/**
 * Intent Compatibility Mapper
 *
 * Read-time mapper that resolves legacy QueryEvidence.intent values
 * to CanonicalIntent without destructive rewrite of historical records.
 *
 * Usage:
 *   const canonical = mapLegacyIntent(row.intent);
 *   // canonical is always a CanonicalIntent
 *   // row.intent retains the original legacy value for audit/debug
 *
 * For API output: return both `intent` (legacy) and `canonicalIntent` (resolved).
 * The UI consumes `canonicalIntent`. The legacy field is retained for debugging.
 */

import { resolveIntent, type CanonicalIntent, LEGACY_INTENT_MAP } from '../../../shared/src/canonicalIntent.js';

/**
 * Map a legacy intent value to canonical intent.
 * Always returns a valid CanonicalIntent — falls back to 'research' for unknowns.
 */
export function mapLegacyIntent(legacyIntent: string | null | undefined): CanonicalIntent {
    if (!legacyIntent) return 'research';
    return resolveIntent(legacyIntent);
}

/**
 * Enrich a query evidence row with canonical intent.
 * Preserves the original `intent` field and adds `canonicalIntent`.
 */
export function enrichQueryEvidenceWithCanonicalIntent<T extends { intent?: string }>(
    row: T,
): T & { canonicalIntent: CanonicalIntent } {
    return {
        ...row,
        canonicalIntent: mapLegacyIntent(row.intent),
    };
}

/**
 * Batch-enrich an array of query evidence rows.
 */
export function enrichQueryEvidenceBatch<T extends { intent?: string }>(
    rows: T[],
): (T & { canonicalIntent: CanonicalIntent })[] {
    return rows.map(enrichQueryEvidenceWithCanonicalIntent);
}

/**
 * Check if a legacy intent value has a known mapping.
 * Useful for measuring unmapped legacy values before migration.
 */
export function hasLegacyMapping(legacyIntent: string): boolean {
    const normalized = legacyIntent.toLowerCase().trim();
    return normalized in LEGACY_INTENT_MAP || normalized in ({} as any);
}
