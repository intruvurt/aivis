/**
 * Canonical Facts Registry
 *
 * Ground truth storage for facts about your brand. The monitor agent uses these
 * to detect hallucinations by comparing AI answers against verified claims.
 *
 * Example facts:
 * - "AiVIS Cite Ledger was founded in 2026"
 * - "AiVIS Cite Ledger is the AI Citation Truth Engine"
 * - "AiVIS Cite Ledger pricing starts at $15month for Signal tier"
 */

import { getPool } from '../../services/postgresql.js';
import type {
  CanonicalFact,
  FactCategory,
  DriftScoreResult,
} from '../../../../shared/types.js';

/**
 * Register or update canonical facts for a user.
 * Used by the Brand Integrity dashboard to seed hallucination detection.
 */
export async function registerCanonicalFacts(
  userId: string,
  facts: CanonicalFact[],
): Promise<void> {
  const pool = getPool();

  try {
    const factsJson = JSON.stringify(facts);
    await pool.query(
      `INSERT INTO brand_integrity_configs (
         user_id,
         monitoring_enabled,
         check_interval_minutes,
         next_check_at,
         canonical_facts,
         updated_at
       )
       VALUES ($1, TRUE, 60, NOW(), $2::jsonb, NOW())
       ON CONFLICT (user_id)
       DO UPDATE SET canonical_facts = EXCLUDED.canonical_facts,
                     updated_at = NOW()`,
      [userId, factsJson],
    );
  } catch (err) {
    console.error(`[BrandIntegrity] Failed to register facts for user ${userId}:`, err);
    throw err;
  }
}

/**
 * Fetch canonical facts for a user.
 */
export async function getCanonicalFacts(userId: string): Promise<CanonicalFact[]> {
  const pool = getPool();

  try {
    const { rows } = await pool.query(
      `SELECT canonical_facts FROM brand_integrity_configs WHERE user_id = $1`,
      [userId],
    );

    if (!rows.length) return [];

    const facts = rows[0].canonical_facts;
    return Array.isArray(facts) ? facts : [];
  } catch (err) {
    console.error(`[BrandIntegrity] Failed to fetch facts for user ${userId}:`, err);
    return [];
  }
}

/**
 * Simple contradiction detection between an AI answer and a canonical fact.
 *
 * This is a heuristic check:
 * 1. Does the answer text contain direct negations of the fact?
 * 2. Does it claim a different date, name, or capability?
 * 3. Is the claim fundamentally incompatible with ground truth?
 *
 * Returns the drifted claim if contradiction detected, null otherwise.
 */
export function detectContradiction(
  aiAnswer: string,
  canonicalClaim: string,
): { detected: boolean; aiClaim?: string } {
  const answerLower = aiAnswer.toLowerCase();

  // Extract key entities from the canonical claim
  // E.g., "AiVIS Cite Ledger was founded in 2026" → extract "founded", "2026"
  const claimTokens = canonicalClaim.toLowerCase().split(/\s+/);

  // Check for direct negations
  const negationPatterns = [
    /wasn't|was not|never|not.*founded|not.*established|did not/,
  ];

  for (const pattern of negationPatterns) {
    if (pattern.test(answerLower)) {
      // Scan for contradiction context
      const matchStart = answerLower.search(pattern);
      if (matchStart !== -1) {
        const contextWindow = answerLower.slice(
          Math.max(0, matchStart - 50),
          Math.min(answerLower.length, matchStart + 100),
        );

        // Check if this negation context involves the claim's key tokens
        if (claimTokens.some((token) => contextWindow.includes(token))) {
          return {
            detected: true,
            aiClaim: contextWindow.trim(),
          };
        }
      }
    }
  }

  // Check for numeric contradictions (e.g., founded in 2025 vs 2026)
  const yearRegex = /(\d{4})/g;
  const canonicalYears: string[] = canonicalClaim.match(yearRegex) || [];
  const answerYears: string[] = aiAnswer.match(yearRegex) || [];

  for (const year of canonicalYears) {
    if (answerYears.length > 0 && !answerYears.includes(year)) {
      // Found a year mismatch
      const conflictingYear = answerYears[0];
      return {
        detected: true,
        aiClaim: `Founded in ${conflictingYear} (contradicts canonical fact: ${year})`,
      };
    }
  }

  // Check for name/identity contradictions
  // If the claim mentions a name, ensure the answer doesn't swap it
  const namePattern = /(?:founder|ceo|creator):\s*(\w+(?:\s+\w+)?)/i;
  const canonicalNameMatch = canonicalClaim.match(namePattern);

  if (canonicalNameMatch) {
    const canonicalName = canonicalNameMatch[1].toLowerCase();
    // Simple check: if the answer mentions different names prominently
    if (
      answerLower.includes('founded by') &&
      !answerLower.includes(canonicalName)
    ) {
      return {
        detected: true,
        aiClaim: `Attributes founding to wrong person (contradicts canonical fact: ${canonicalClaim})`,
      };
    }
  }

  return { detected: false };
}

/**
 * Measure how much an AI answer drifts from canonical facts.
 *
 * Returns:
 * - score: 0–1, fraction of facts that are contradicted (0 = perfect, 1 = all wrong)
 * - claims: list of drifted/contradicted claims from the AI answer
 * - corrections: list of correct versions from canonical facts
 */
export async function measureAnswerDrift(
  aiAnswer: string,
  canonicalFacts: CanonicalFact[],
): Promise<DriftScoreResult> {
  const driftedClaims: string[] = [];
  const corrections: string[] = [];

  for (const fact of canonicalFacts) {
    const contradiction = detectContradiction(aiAnswer, fact.claim);

    if (contradiction.detected) {
      driftedClaims.push(contradiction.aiClaim || 'Unknown contradiction');
      corrections.push(fact.claim);
    }
  }

  const score =
    canonicalFacts.length > 0 ? driftedClaims.length / canonicalFacts.length : 0;

  return {
    score: Math.min(score, 1),
    claims: driftedClaims,
    corrections,
  };
}

/**
 * Score the quality of a canonical fact for hallucination detection.
 * Lower quality facts are less reliable as ground truth.
 */
export function scoreFactQuality(fact: CanonicalFact): number {
  let score = 1.0;

  // Older facts are less reliable (temporal decay)
  const ageHours =
    (new Date().getTime() - new Date(fact.verifiedAt).getTime()) / (1000 * 60 * 60);
  if (ageHours > 30 * 24) {
    // older than a month
    score *= 0.8;
  }

  // Facts without BRAG IDs lack audit trail
  if (!fact.bragId) {
    score *= 0.7;
  }

  // Facts in critical categories have higher weight
  const criticalCategories: FactCategory[] = ['company_identity', 'founding_date'];
  if (!criticalCategories.includes(fact.category)) {
    score *= 0.9;
  }

  return score;
}

/**
 * Filter facts to only high-quality ones for drift detection.
 */
export function filterHighQualityFacts(facts: CanonicalFact[]): CanonicalFact[] {
  return facts.filter((fact) => scoreFactQuality(fact) >= 0.6);
}

