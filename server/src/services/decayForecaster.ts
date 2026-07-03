/**
 * Decay Forecaster — Exponential decay model for visibility predictions.
 *
 * Predicts score decline based on historical audit trends using exponential decay:
 *   score(t) = base_score * exp(-decay_rate * t)
 *
 * Enables:
 * - Proactive audit triggers when forecast shows >10 pt drop in 7 days
 * - Decay factor identification (citation, schema, heading, SEO, multi)
 * - Half-life estimation for domain persistence
 *
 * Part of Phase 4 (Longitudinal Persistence & Decay Tracking moat).
 */

import { getPool } from './postgresql.js';

export interface DecayForecast {
  entity_id: string;
  forecast_date: string; // Date ISO string
  predicted_score: number; // 0-100
  confidence: number; // 0-1
  decay_factors: {
    primary_decay_vector: 'citation' | 'schema' | 'heading' | 'seo' | 'multi';
    estimated_half_life_days: number;
    decay_rate: number; // exponential decay constant λ
    days_until_10pt_drop: number; // Days until predicted drop ≥ 10 points
  };
}

/**
 * Fit exponential decay model to historical audit trends.
 * Returns decay rate (λ) for score(t) = base_score * exp(-λ * t).
 */
function fitExponentialDecay(
  historicalScores: Array<{ daysAgo: number; score: number }>,
): { baseScore: number; decayRate: number; halfLifeDays: number } {
  if (historicalScores.length < 2) {
    return { baseScore: 100, decayRate: 0, halfLifeDays: Infinity };
  }

  const sorted = [...historicalScores].sort((a, b) => a.daysAgo - b.daysAgo);
  const mostRecent = sorted[sorted.length - 1];
  const baseScore = mostRecent.score;

  let sumXY = 0;
  let sumX = 0;
  let count = 0;

  for (const point of sorted.slice(0, -1)) {
    if (point.score <= 0) continue;

    const relativeScore = point.score / baseScore;
    if (relativeScore <= 0) continue;

    const lnScore = Math.log(relativeScore);
    const t = point.daysAgo;

    sumXY += t * lnScore;
    sumX += t;
    count++;
  }

  if (count < 2) {
    return { baseScore, decayRate: 0, halfLifeDays: Infinity };
  }

  const meanX = sumX / count;
  const meanY = sumXY / count;

  let numerator = 0;
  let denominator = 0;
  for (const point of sorted.slice(0, -1)) {
    if (point.score <= 0) continue;
    const relativeScore = point.score / baseScore;
    if (relativeScore <= 0) continue;

    const lnScore = Math.log(relativeScore);
    const t = point.daysAgo;
    numerator += (t - meanX) * (lnScore - meanY);
    denominator += (t - meanX) ** 2;
  }

  const slope = denominator !== 0 ? numerator / denominator : 0;
  const decayRate = Math.max(0, -slope);
  const halfLifeDays = decayRate > 0 ? Math.log(2) / decayRate : Infinity;

  return { baseScore, decayRate, halfLifeDays };
}

/**
 * Identify primary decay vector (which dimension is decaying most).
 */
async function identifyDecayVector(
  entity_id: string,
  decayRate: number,
): Promise<'citation' | 'schema' | 'heading' | 'seo' | 'multi'> {
  if (decayRate === 0) return 'multi';

  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT category_scores FROM score_trends WHERE entity_id = $1 ORDER BY date DESC LIMIT 5`,
    [entity_id],
  );

  if (rows.length < 2) return 'multi';

  const catScores = rows.map((r) => (r.category_scores || {}) as Record<string, number>);
  const dimensions = ['citation', 'schema', 'heading', 'seo'] as const;
  let maxDecline = 0;
  let decayingDim: (typeof dimensions)[number] = 'citation';

  for (const dim of dimensions) {
    const scores = catScores.map((cs) => cs[dim] ?? 0).filter((s) => s > 0);
    if (scores.length < 2) continue;

    const decline = (scores[0] - scores[scores.length - 1]) / Math.max(1, scores[0]);
    if (decline > maxDecline) {
      maxDecline = decline;
      decayingDim = dim;
    }
  }

  return maxDecline > 0.15 ? decayingDim : 'multi';
}

/**
 * Forecast entity score using exponential decay model.
 */
export async function forecastEntityScore(
  entity_id: string,
  forecastDaysAhead = 30,
): Promise<DecayForecast | null> {
  const pool = getPool();

  const { rows: trendRows } = await pool.query(
    `SELECT date, score_0_100, category_scores FROM score_trends WHERE entity_id = $1 AND trend_basis = 'audit' ORDER BY date DESC LIMIT 20`,
    [entity_id],
  );

  if (trendRows.length < 2) return null;

  const today = new Date();
  const historicalScores = trendRows.map((row) => {
    const daysAgo = Math.floor((today.getTime() - new Date(row.date).getTime()) / (1000 * 60 * 60 * 24));
    return { daysAgo, score: Number(row.score_0_100 || 0) };
  });

  const { baseScore, decayRate, halfLifeDays } = fitExponentialDecay(historicalScores);

  const predictedScore = Math.max(0, Math.min(100, baseScore * Math.exp(-decayRate * forecastDaysAhead)));

  let daysTo10Pt = Infinity;
  if (decayRate > 0 && baseScore > 10) {
    daysTo10Pt = Math.log(baseScore / (baseScore - 10)) / decayRate;
  }

  const decayVector = await identifyDecayVector(entity_id, decayRate);
  const confidence = Math.min(1.0, Math.max(0.4, 0.7 + trendRows.length * 0.05));

  const forecastDate = new Date(today.getTime() + forecastDaysAhead * 24 * 60 * 60 * 1000);

  return {
    entity_id,
    forecast_date: forecastDate.toISOString().split('T')[0],
    predicted_score: Math.round(predictedScore),
    confidence,
    decay_factors: {
      primary_decay_vector: decayVector,
      estimated_half_life_days: Math.round(halfLifeDays),
      decay_rate: Number(decayRate.toFixed(6)),
      days_until_10pt_drop: Math.round(daysTo10Pt),
    },
  };
}

/**
 * Store forecast in database.
 */
export async function persistForecast(forecast: DecayForecast): Promise<void> {
  const pool = getPool();

  const decayFactors = JSON.stringify(forecast.decay_factors);

  const updateResult = await pool.query(
    `UPDATE decay_forecasts
     SET predicted_score = $3,
         confidence = $4,
         decay_factors = $5::jsonb
     WHERE entity_id = $1
       AND forecast_date = $2`,
    [forecast.entity_id, forecast.forecast_date, forecast.predicted_score, forecast.confidence, decayFactors],
  );

  if ((updateResult.rowCount ?? 0) === 0) {
    await pool.query(
      `INSERT INTO decay_forecasts (entity_id, forecast_date, predicted_score, confidence, decay_factors)
       VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [forecast.entity_id, forecast.forecast_date, forecast.predicted_score, forecast.confidence, decayFactors],
    );
  }
}

/**
 * Check if entity should trigger a preemptive audit (>10pt drop in 7 days).
 */
export async function checkAndTriggerPreemptiveAudit(
  entity_id: string,
): Promise<{ triggered: boolean; reason?: string } | null> {
  const forecast = await forecastEntityScore(entity_id, 7);

  if (!forecast) return null;

  const drop = forecast.decay_factors.days_until_10pt_drop;
  if (drop <= 7) {
    return {
      triggered: true,
      reason: `Forecasted ${Math.round(forecast.decay_factors.estimated_half_life_days)}-day half-life; 10pt drop in ${Math.round(drop)} days`,
    };
  }

  return { triggered: false };
}

export default forecastEntityScore;
