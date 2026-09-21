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

// ── Canonical intent taxonomy ──
// Every query in the system must be classified as exactly one of these.
// The order reflects the buyer journey from awareness → evaluation → decision.
export type CanonicalIntent =
    // Awareness: user is learning about a problem or domain
    | 'definition'           // "What is AI visibility?"
    | 'problem'              // "Why isn't my site cited by ChatGPT?"
    | 'education'            // "How do AI answer engines work?"

    // Evaluation: user is comparing options
    | 'comparison'           // "AiVIS vs Profound"
    | 'alternative'          // "Alternatives to AiVIS"
    | 'evaluation'           // "Is AiVIS worth it?"

    // Decision: user is ready to act
    | 'recommendation'       // "Best AI visibility tools"
    | 'buyer_intent'         // "AiVIS pricing"
    | 'category_leader'      // "Top AI citation monitoring platforms"

    // Authority: user is verifying credibility
    | 'industry_authority'   // "Who is the expert in AI visibility?"
    | 'trust'                // "Is AiVIS legitimate?"

    // Navigation: user is looking for something specific
    | 'brand'                // "AiVIS Cite Ledger"
    | 'competitor'           // "What does Profound do?"
    | 'local'                // "AI visibility tools near me"

    // Research: deep investigation
    | 'research'             // "How do AI models select sources?"
    | 'technical'            // "Schema.org requirements for AI crawlers"
    | 'product';             // "Product-specific query — schema markup and entity clarity determine citation"

// ── Intent metadata for display and routing ──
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

// ── Canonical intent registry ──
// The single source of truth for intent display, routing, and filtering.
export const CANONICAL_INTENTS: Record<CanonicalIntent, IntentMeta> = {
    definition: {
        intent: 'definition',
        label: 'Definition',
        color: 'blue',
        stage: 'awareness',
        citationTestRelevant: true,
    },
    problem: {
        intent: 'problem',
        label: 'Problem',
        color: 'red',
        stage: 'awareness',
        citationTestRelevant: true,
    },
    education: {
        intent: 'education',
        label: 'Education',
        color: 'cyan',
        stage: 'awareness',
        citationTestRelevant: true,
    },
    comparison: {
        intent: 'comparison',
        label: 'Comparison',
        color: 'amber',
        stage: 'evaluation',
        citationTestRelevant: true,
    },
    alternative: {
        intent: 'alternative',
        label: 'Alternative',
        color: 'orange',
        stage: 'evaluation',
        citationTestRelevant: true,
    },
    evaluation: {
        intent: 'evaluation',
        label: 'Evaluation',
        color: 'yellow',
        stage: 'evaluation',
        citationTestRelevant: true,
    },
    recommendation: {
        intent: 'recommendation',
        label: 'Recommendation',
        color: 'emerald',
        stage: 'decision',
        citationTestRelevant: true,
    },
    buyer_intent: {
        intent: 'buyer_intent',
        label: 'Buyer Intent',
        color: 'green',
        stage: 'decision',
        citationTestRelevant: true,
    },
    category_leader: {
        intent: 'category_leader',
        label: 'Category Leader',
        color: 'violet',
        stage: 'decision',
        citationTestRelevant: true,
    },
    industry_authority: {
        intent: 'industry_authority',
        label: 'Authority',
        color: 'purple',
        stage: 'authority',
        citationTestRelevant: true,
    },
    trust: {
        intent: 'trust',
        label: 'Trust',
        color: 'teal',
        stage: 'authority',
        citationTestRelevant: true,
    },
    brand: {
        intent: 'brand',
        label: 'Brand',
        color: 'slate',
        stage: 'navigation',
        citationTestRelevant: true,
    },
    competitor: {
        intent: 'competitor',
        label: 'Competitor',
        color: 'rose',
        stage: 'navigation',
        citationTestRelevant: true,
    },
    local: {
        intent: 'local',
        label: 'Local',
        color: 'lime',
        stage: 'navigation',
        citationTestRelevant: false,
    },
    research: {
        intent: 'research',
        label: 'Research',
        color: 'indigo',
        stage: 'research',
        citationTestRelevant: true,
    },
    technical: {
        intent: 'technical',
        label: 'Technical',
        color: 'zinc',
        stage: 'research',
        citationTestRelevant: true,
    },
    product: {
        intent: 'product',
        label: 'Product',
        color: 'emerald',
        stage: 'evaluation',
        citationTestRelevant: true,
    },
};

// ── Mapping from legacy intent values to canonical ──
// Use this to migrate existing data without breaking references.
export const LEGACY_INTENT_MAP: Record<string, CanonicalIntent> = {
    // From QueryEvidence.intent (#3)
    'direct': 'brand',
    'intent': 'buyer_intent',        // Confusingly named in old taxonomy
    'comparative': 'comparison',
    'longtail': 'research',
    'category': 'category_leader',

    // From QueryFamily (#4)
    'how_it_works': 'education',
    'features': 'evaluation',
    'pricing': 'buyer_intent',
    'alternatives': 'alternative',
    'reviews': 'evaluation',
    'use_case': 'problem',
    'problem_pain': 'problem',
    'category_leader': 'category_leader',

    // From GeneratedQueryIntent (#5)
    'desired_outcome': 'recommendation',
    'evaluation': 'evaluation',

    // From QueryWithIntent.intent (#6) — the unbounded string
    'product': 'product',
    'research': 'research',
    'buyer_intent': 'buyer_intent',

    // From systemGeneratedQueries.queryType (#7)
    'long_tail': 'research',

    // From answerPresenceService INTENT_FAMILIES (#8)
    // 'definition', 'product', 'comparison', 'problem', 'evaluation', 'alternative' — already canonical

    // From deterministicCitationRateMeasurement (#9)
    'calibration': 'research',
    'pain_recognition': 'problem',
    'solution_seeking': 'recommendation',
    'competitive_compare': 'comparison',
    'authority_check': 'industry_authority',
    'buyer_decision': 'buyer_intent',
    'category_ownership': 'category_leader',

    // From gscQueryEnrichment (#10)
    'navigational': 'brand',
    'informational': 'definition',
    'commercial': 'buyer_intent',
    'transactional': 'buyer_intent',
    'procedural': 'education',

    // From UI QueryIntentCategory (#11) — most values already canonical
    'industry_authority': 'industry_authority',

    // From UI INTENT_COLORS (#12)
    'category_leadership': 'category_leader',
    'authority': 'industry_authority',

    // From IntentBucket (#13)
    'outcome': 'recommendation',
    'decision': 'buyer_intent',
    'pain': 'problem',

    // From AloeSeedPrompt (#14)
    'buyer': 'buyer_intent',
};

// ── Helper: resolve a legacy intent to canonical ──
export function resolveIntent(legacyIntent: string | null | undefined): CanonicalIntent {
    if (!legacyIntent) return 'research';
    const normalized = legacyIntent.toLowerCase().trim();
    if (normalized in LEGACY_INTENT_MAP) {
        return LEGACY_INTENT_MAP[normalized];
    }
    if (normalized in CANONICAL_INTENTS) {
        return normalized as CanonicalIntent;
    }
    // Unknown intent — default to 'research' (least specific)
    console.warn(`[intent] Unknown legacy intent "${legacyIntent}", defaulting to "research"`);
    return 'research';
}

// ── Helper: get all intents for a buyer journey stage ──
export function getIntentsByStage(stage: IntentMeta['stage']): CanonicalIntent[] {
    return Object.values(CANONICAL_INTENTS)
        .filter(meta => meta.stage === stage)
        .map(meta => meta.intent);
}

// ── Helper: check if an intent is citation-test relevant ──
export function isCitationTestRelevant(intent: CanonicalIntent): boolean {
    return CANONICAL_INTENTS[intent]?.citationTestRelevant ?? false;
}
