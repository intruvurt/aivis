/**
 * GRADING Gate
 *
 * Purpose: "How valuable is fixing this?"
 *
 * Ranks validated findings by business impact. Uses the existing severity
 * weighting and adds citation-importance context to prioritize the fixes
 * that move the needle.
 *
 * Reuses: BASED gate severity weights + rule engine families.
 */

import type { BragFinding } from '@aivis/shared-types';
import type { BragGateInput, GradingGateResult } from '../bragTypes.js';
import { BASED_SEVERITY_WEIGHTS } from './basedGate.js';

/** Families that carry high citation impact. */
const HIGH_IMPACT_FAMILIES = new Set([
    'crawlability',
    'indexability',
    'schema',
    'entity',
    'structured_data',
]);

/** Families that carry medium citation impact. */
const MEDIUM_IMPACT_FAMILIES = new Set([
    'content',
    'headings',
    'meta',
    'performance',
]);

/**
 * Run the GRADING gate.
 * Ranks findings by severity weight + family impact + confidence.
 */
export function runGradingGate(input: BragGateInput, findings: BragFinding[]): GradingGateResult {
    const ranked = findings
        .map((f) => {
            const severityWeight = BASED_SEVERITY_WEIGHTS[f.severity] ?? 0;
            const familyImpact = HIGH_IMPACT_FAMILIES.has(f.family ?? '')
                ? 1.0
                : MEDIUM_IMPACT_FAMILIES.has(f.family ?? '')
                    ? 0.6
                    : 0.3;
            const confidence = f.confidence ?? 0.5;

            // impactScore 0-100: severity weight (max 15) * family impact * confidence
            const impactScore = Math.min(100, Math.round((severityWeight / 15) * 100 * familyImpact * confidence));

            const priority: 'HIGH' | 'MEDIUM' | 'LOW' =
                impactScore >= 60 ? 'HIGH' : impactScore >= 30 ? 'MEDIUM' : 'LOW';

            return { ...f, impactScore, priority };
        })
        .sort((a, b) => b.impactScore - a.impactScore);

    const evidence = ranked.slice(0, 5).map((f) => ({
        source: `finding:${f.brag_id}`,
        claim: f.title,
        matchScore: f.impactScore / 100,
        detail: `priority=${f.priority}, impactScore=${f.impactScore}`,
    }));

    return {
        gate: 'GRADING',
        passed: true, // Grading always produces a ranking
        confidence: ranked.length > 0 ? 0.9 : 1.0,
        rankedFindings: ranked,
        evidence,
    };
}