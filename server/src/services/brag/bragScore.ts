/**
 * BRAG Score
 *
 * Derives a single 0-100 score from the four gate results.
 * The score is evidence-derived, not a model guess.
 *
 * Formula:
 *   Start at 100.
 *   Subtract severity deductions from BASED findings.
 *   Apply a RETRIEVAL penalty if content is not crawlable.
 *   Apply an AUDITABLE penalty if content drifted significantly.
 *   Clamp to [0, 100].
 */

import type { BragResult } from './bragTypes.js';
import { BASED_SEVERITY_WEIGHTS } from './gates/basedGate.js';

/**
 * Compute the BRAG score from gate results.
 * Returns a score and the reasons for deductions (explainable output).
 */
export function computeBragScore(
    basedFindings: Array<{ severity: string; is_hard_blocker: boolean }>,
    retrieval: { crawlable: boolean; extractionScore: number },
    auditable: { passed: boolean; contentDrift: number; hasBaseline: boolean },
): { score: number; deductions: Array<{ reason: string; points: number }> } {
    let score = 100;
    const deductions: Array<{ reason: string; points: number }> = [];

    // 1. Severity deductions from BASED findings
    for (const f of basedFindings) {
        const weight = BASED_SEVERITY_WEIGHTS[f.severity] ?? 0;
        if (weight > 0) {
            score -= weight;
            deductions.push({ reason: `Finding (${f.severity})`, points: weight });
        }
    }

    // 2. RETRIEVAL penalty — non-crawlable content is a hard cap
    if (!retrieval.crawlable) {
        score -= 25;
        deductions.push({ reason: 'Content not crawlable by AI crawlers', points: 25 });
    } else if (retrieval.extractionScore < 40) {
        score -= 10;
        deductions.push({ reason: 'Low extraction readiness', points: 10 });
    }

    // 3. AUDITABLE penalty — significant content drift reduces trust
    if (auditable.hasBaseline && !auditable.passed) {
        const penalty = Math.round(auditable.contentDrift * 15);
        score -= penalty;
        deductions.push({ reason: 'Content drift detected', points: penalty });
    }

    // Clamp
    score = Math.max(0, Math.min(100, Math.round(score)));

    return { score, deductions };
}

/** Build the final BRAG result object. */
export function buildBragResult(
    partial: Omit<BragResult, 'score' | 'rootHash'>,
    score: number,
    rootHash: string,
): BragResult {
    return {
        ...partial,
        score,
        rootHash,
    };
}