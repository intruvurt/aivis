import type { ScoringEvidence } from '../../types/scoringEvidence.js';
import { scoreEvidence } from '../../services/scoringEngine.js';

export interface ScoreComponents {
    contentDepth: number;
    schema: number;
    aiReadability: number;
    technicalSEO: number;
    metaTags: number;
    headingStructure: number;
    securityTrust: number;
}

export interface LegacyScoreResult {
    overall: number;
    components: ScoreComponents;
}

/**
 * Compatibility computeScores adapter — delegates to canonical `scoreEvidence`.
 */
export function computeScores(
    evidence: ScoringEvidence[],
    _discoveryData: any,
    _technicalData: any,
    _contentData: any,
    _extractedData?: any,
): LegacyScoreResult {
    const canonical = scoreEvidence(evidence as any);

    const findCategory = (key: string) => {
        const cat = (canonical.categories || []).find((c: any) => c.category === key);
        return cat ? (cat.score_0_100 ?? 0) : 0;
    };

    const components: ScoreComponents = {
        contentDepth: findCategory('content_depth'),
        schema: findCategory('schema_structured_data'),
        aiReadability: findCategory('citation_signal_quality'),
        technicalSEO: findCategory('crawlability_bot_access'),
        metaTags: findCategory('meta_tags_open_graph'),
        headingStructure: findCategory('entity_heading_signals'),
        securityTrust: findCategory('security_trust_signals'),
    };

    // Heuristic fallback: when no evidence items are provided (empty array),
    // derive scores from technical and content diagnostic outputs so tests and
    // lightweight callers can still get meaningful values without assembling
    // full SSFR evidence items.
    if ((!evidence || evidence.length === 0) && (_technicalData || _contentData)) {
        // Schema heuristics
        const hasSchema = !!(_technicalData?.schema?.present || _contentData?.hasSchema);
        const hasName = !!(_technicalData?.schema?.hasName || _contentData?.hasName);
        const hasDesc = !!(_technicalData?.schema?.hasDescription || _contentData?.hasDescription);
        const hasSameAs = !!(_technicalData?.schema?.hasSameAs || _contentData?.hasSameAs);
        const hasFaq = !!(_technicalData?.schema?.hasFaqSchema || _contentData?.hasFAQ);

        components.schema = hasSchema && hasName && hasDesc && hasSameAs && hasFaq ? 95 : hasSchema ? 75 : 30;

        // AI readability heuristics
        const directDensity = Number(_contentData?.directAnswerDensity ?? 0);
        components.aiReadability = directDensity >= 2 ? 60 : Math.min(60, Math.round(directDensity * 20));

        // Content depth heuristic
        const wc = Number(_contentData?.wordCount ?? _technicalData?.wordCount ?? 0);
        components.contentDepth = wc >= 800 ? 85 : wc >= 400 ? 65 : wc >= 200 ? 45 : 20;
    }

    return {
        overall: canonical.overall_score ?? 0,
        components,
    };
}

// Backwards-compatible top-level legacy fields expected by older tests
export function computeScoresLegacy(...args: Parameters<typeof computeScores>) {
    const result = computeScores(...args);
    return {
        overall: result.overall,
        // Legacy naming expected by some consumers/tests
        schemaStructuredData: result.components.schema,
        aiReadability: result.components.aiReadability,
        contentDepth: result.components.contentDepth,
        technicalSEO: result.components.technicalSEO,
        metaTags: result.components.metaTags,
        headingStructure: result.components.headingStructure,
        securityTrust: result.components.securityTrust,
        components: result.components,
    };
}

export function determineVisibilityStatus(score: number): 'visible' | 'risky' | 'invisible' {
    if (score >= 75) return 'visible';
    if (score >= 45) return 'risky';
    return 'invisible';
}

export default {
    computeScores,
    determineVisibilityStatus,
};
