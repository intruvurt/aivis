import type { CitationEvaluation, CitationScoreResult } from './types.js';

/**
 * Deterministic scoring function that maps a parsed `CitationEvaluation`
 * into a reproducible 0..100 score and a conservative verdict.
 *
 * Rules are intentionally simple and testable. This prevents directly
 * trusting LLM numeric outputs and makes the scoring auditable.
 */
export function calculateCitationScore(e: CitationEvaluation): CitationScoreResult {
    const breakdown: Record<string, number> = {};
    let score = 0;

    // Base: detection
    if (e.entityDetected) {
        breakdown.entityDetected = 30;
        score += 30;
    } else {
        breakdown.entityDetected = 0;
    }

    // Mention type
    switch (e.mentionType) {
        case 'primary':
            breakdown.mentionType = 25;
            score += 25;
            break;
        case 'secondary':
            breakdown.mentionType = 15;
            score += 15;
            break;
        case 'incidental':
            breakdown.mentionType = 5;
            score += 5;
            break;
        case 'negative':
            breakdown.mentionType = 0;
            break;
        case 'absent':
            breakdown.mentionType = 0;
            break;
        default:
            breakdown.mentionType = 0;
    }

    // Position bonus (early mentions are stronger)
    if (typeof e.position === 'number' && e.position > 0) {
        // position 1 -> +20, position 2 -> +15, position 3 -> +10, else diminishing
        const posBonus = Math.max(0, 20 - (e.position - 1) * 5);
        breakdown.position = posBonus;
        score += posBonus;
    } else {
        breakdown.position = 0;
    }

    // Confidence scales into 0..25
    const confBonus = Math.round(Math.max(0, Math.min(1, e.confidence)) * 25);
    breakdown.confidence = confBonus;
    score += confBonus;

    // Attribution reasons: provide small additive bonuses for strong signals
    let reasonBonus = 0;
    if (Array.isArray(e.attributionReasons)) {
        if (e.attributionReasons.includes('schema_signal')) reasonBonus += 8;
        if (e.attributionReasons.includes('third_party_validation')) reasonBonus += 8;
        if (e.attributionReasons.includes('entity_authority')) reasonBonus += 6;
        if (e.attributionReasons.includes('unique_data')) reasonBonus += 4;
    }
    breakdown.attributionReasons = reasonBonus;
    score += reasonBonus;

    // Clamp score
    const clamped = Math.max(0, Math.min(100, Math.round(score)));

    // Verdict logic
    let verdict: CitationScoreResult['verdict'] = 'uncited_gap';
    if (e.misconception) verdict = 'misconception';
    else if (e.unsupportedClaim) verdict = 'unsupported_claim';
    else if (!e.entityDetected) verdict = 'uncited_gap';
    else if (clamped >= 60) verdict = 'citation_confirmed';
    else verdict = 'entity_mentioned_only';

    return {
        score: clamped,
        breakdown,
        verdict,
    };
}

export function evaluateCitationEvaluation(e: CitationEvaluation): CitationScoreResult {
    // Defensive normalization
    const safe: CitationEvaluation = {
        entityDetected: Boolean(e.entityDetected),
        mentionType: e.mentionType ?? 'absent',
        position: typeof e.position === 'number' ? e.position : undefined,
        attributionReasons: Array.isArray(e.attributionReasons) ? e.attributionReasons : [],
        confidence: typeof e.confidence === 'number' ? Math.max(0, Math.min(1, e.confidence)) : 0,
        model: e.model,
        promptVersion: e.promptVersion,
        timestamp: e.timestamp,
        misconception: Boolean(e.misconception),
        unsupportedClaim: Boolean(e.unsupportedClaim),
    };

    return calculateCitationScore(safe);
}
