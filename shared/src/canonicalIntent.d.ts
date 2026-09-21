/**
 * Canonical Intent Taxonomy
 *
 * Single source of truth for query intent classification across the entire
 * AiVIS pipeline. Replaces 18+ competing intent definitions with one canonical set.
 *
 * Design principles:
 * 1. Every query in the system must be classified as exactly one CanonicalIntent.
 * 2. The server assigns intent at query generation time. The UI consumes it directly.
 * 3. No service may define its own intent values. No client-side reclassification.
 * 4. The taxonomy covers the full buyer journey from awareness to decision.
 */
export type CanonicalIntent = 'definition' | 'problem' | 'education' | 'comparison' | 'alternative' | 'evaluation' | 'recommendation' | 'buyer_intent' | 'category_leader' | 'industry_authority' | 'trust' | 'brand' | 'competitor' | 'local' | 'research' | 'technical' | 'product';
export interface IntentMeta {
    /** Canonical intent value */
    intent: CanonicalIntent;
    /** Human-readable label */
    label: string;
    /** Color token for UI display */
    color: string;
    /** Buyer journey stage */
    stage: 'awareness' | 'evaluation' | 'decision' | 'authority' | 'navigation' | 'research';
    /** Whether this intent typically appears in citation tests */
    citationTestRelevant: boolean;
}
export declare const CANONICAL_INTENTS: Record<CanonicalIntent, IntentMeta>;
export declare const LEGACY_INTENT_MAP: Record<string, CanonicalIntent>;
export declare function resolveIntent(legacyIntent: string | null | undefined): CanonicalIntent;
export declare function getIntentsByStage(stage: IntentMeta['stage']): CanonicalIntent[];
export declare function isCitationTestRelevant(intent: CanonicalIntent): boolean;
