/**
 * Score Decay Detection Service
 *
 * Detects multi-dimensional decay in audit scores across time.
 * Identifies which score dimensions (citation, schema, heading, SEO) have decayed
 * and computes decay severity and vectors.
 *
 * Part of the longitudinal persistence/decay tracking moat.
 */

import { getPool } from './postgresql.js';

export type DecayVector = 'citation' | 'schema' | 'heading' | 'seo' | 'multi' | 'no_decay';
export type DecaySeverity = 'critical' | 'high' | 'medium' | 'low';

export interface DecayFactor {
  name: string;
  prior_score: number;
  current_score: number;
  decay_amount: number;
  decay_percentage: number;
}

export interface ScoreDecayResult {
  total_decay: number; // Negative number (e.g., -15 means 15-point drop)
  decay_vector: DecayVector;
  decay_severity: DecaySeverity;
  factors: Record<string, DecayFactor>;
  prior_audit_id: string | null;
  current_audit_id: string | null;
  decay_detected_at: string;
}

/**
 * Detect score decay between two audits.
 * Compares category scores and identifies which dimensions have decayed.
 *
 * @param currentAuditId - The current audit UUID
 * @param priorAuditId - The prior audit UUID (optional, will fetch most recent if not provided)
 * @returns Decay detection result or null if insufficient data
 */
export async function detectScoreDecay(
  currentAuditId: string,
  priorAuditId?: string | null,
): Promise<ScoreDecayResult | null> {
  const pool = getPool();

  type AuditQueryRow = { id: string; visibility_score: number | null; result: Record<string, unknown> | null };

  // Fetch current audit
  const { rows: currentRows } = await pool.query<AuditQueryRow>(
    `SELECT id, visibility_score, result FROM audits WHERE id = $1`,
    [currentAuditId],
  );

  if (!currentRows[0]) return null;

  const currentAudit = currentRows[0];
  const currentScore = Number(currentAudit.visibility_score || 0);
  const currentResult = (currentAudit.result || {}) as Record<string, unknown>;

  // Get category scores from audit result JSON (Law 3: score lineage)
  const currentCategoryScores = (currentResult['category_scores'] || {}) as Record<string, number>;

  // Fetch prior audit if not provided
  let priorAudit: AuditQueryRow | null = null;
  if (priorAuditId) {
    const { rows: priorRows } = await pool.query<AuditQueryRow>(
      `SELECT id, visibility_score, result FROM audits WHERE id = $1`,
      [priorAuditId],
    );
    priorAudit = priorRows[0] || null;
  } else {
    // Get the most recent audit before current one for this entity
    const { rows: priorRows } = await pool.query<AuditQueryRow>(
      `SELECT a.id, a.visibility_score, a.result
       FROM audits a
       WHERE a.entity_id = (SELECT entity_id FROM audits WHERE id = $1)
         AND a.created_at < (SELECT created_at FROM audits WHERE id = $1)
       ORDER BY a.created_at DESC
       LIMIT 1`,
      [currentAuditId],
    );
    priorAudit = priorRows[0] || null;
  }

  if (!priorAudit) return null;

  const priorScore = Number(priorAudit.visibility_score || 0);
  const priorResult = (priorAudit.result || {}) as Record<string, unknown>;
  const priorCategoryScores = (priorResult['category_scores'] || {}) as Record<string, number>;

  // Compute total decay
  const totalDecay = currentScore - priorScore; // Negative if dropped

  // Analyze category-level decay
  const factors: Record<string, DecayFactor> = {};
  let decayingFactorCount = 0;

  for (const [category, currentCategoryScore] of Object.entries(currentCategoryScores)) {
    const priorCategoryScore = priorCategoryScores[category] || 0;
    const decayAmount = currentCategoryScore - priorCategoryScore;

    if (decayAmount < 0) {
      decayingFactorCount++;
    }

    factors[category] = {
      name: category,
      prior_score: priorCategoryScore,
      current_score: currentCategoryScore,
      decay_amount: decayAmount,
      decay_percentage: priorCategoryScore > 0 ? (decayAmount / priorCategoryScore) * 100 : 0,
    };
  }

  // Determine decay vector (which dimension(s) decayed)
  let decayVector: DecayVector = 'no_decay';

  const citationDecayed = (factors['citation'] || {}).decay_amount < 0;
  const schemaDecayed = (factors['schema'] || {}).decay_amount < 0;
  const headingDecayed = (factors['heading'] || {}).decay_amount < 0;
  const seoDecayed = (factors['seo'] || {}).decay_amount < 0;

  const decayedDimensions = [citationDecayed, schemaDecayed, headingDecayed, seoDecayed].filter(Boolean).length;

  if (decayedDimensions === 0) {
    decayVector = 'no_decay';
  } else if (decayedDimensions === 1) {
    if (citationDecayed) decayVector = 'citation';
    else if (schemaDecayed) decayVector = 'schema';
    else if (headingDecayed) decayVector = 'heading';
    else if (seoDecayed) decayVector = 'seo';
  } else {
    decayVector = 'multi';
  }

  // Determine severity
  let severity: DecaySeverity = 'low';
  const decayMagnitude = Math.abs(totalDecay);
  if (decayMagnitude >= 15) severity = 'critical';
  else if (decayMagnitude >= 10) severity = 'high';
  else if (decayMagnitude >= 5) severity = 'medium';
  else severity = 'low';

  return {
    total_decay: totalDecay,
    decay_vector: decayVector,
    decay_severity: severity,
    factors,
    prior_audit_id: priorAudit.id,
    current_audit_id: currentAuditId,
    decay_detected_at: new Date().toISOString(),
  };
}

/**
 * Detect decay for an entity by comparing its two most recent audit snapshots.
 * Convenience wrapper that resolves audit IDs from entity_id automatically.
 *
 * @param entityId - The entity TEXT id (e.g. 'ent-example.com')
 * @returns Decay result or null if fewer than 2 audits exist
 */
export async function detectLatestScoreDecay(
  entityId: string,
): Promise<ScoreDecayResult | null> {
  const pool = getPool();

  const { rows } = await pool.query<{ id: string }>(
    `SELECT id FROM audits WHERE entity_id = $1 ORDER BY created_at DESC LIMIT 2`,
    [entityId],
  );

  if (rows.length < 2) return null;

  const [currentAuditId, priorAuditId] = rows.map((r) => r.id);
  return detectScoreDecay(currentAuditId, priorAuditId);
}

/**
 * Get the decay history for an entity (last N audits with decay analysis).
 *
 * @param entityId - The entity UUID
 * @param limit - Number of audits to analyze (default 10)
 * @returns Array of decay results
 */
export async function getEntityDecayHistory(
  entityId: string,
  limit = 10,
): Promise<ScoreDecayResult[]> {
  const pool = getPool();

  const { rows: audits } = await pool.query<{ id: string; created_at: string }>(
    `SELECT id, visibility_score, result, created_at
     FROM audits
     WHERE entity_id = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [entityId, Math.min(limit, 50)],
  );

  const results: ScoreDecayResult[] = [];

  // Compute decay between consecutive audits
  for (let i = 0; i < audits.length - 1; i++) {
    const current = audits[i];
    const prior = audits[i + 1];

    try {
      const decay = await detectScoreDecay(current.id, prior.id);
      if (decay) results.push(decay);
    } catch (err) {
      console.warn(
        `[score-decay] Failed to detect decay between audits ${current.id} and ${prior.id}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  return results;
}
