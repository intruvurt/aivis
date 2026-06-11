/**
 * Score Trending Service
 *
 * Aggregates and interpolates audit score data over time.
 * Creates score trend records for dashboard visualization and forecasting.
 *
 * Part of the longitudinal persistence/decay tracking moat.
 */

import { getPool } from './postgresql.js';

export interface ScoreTrendRecord {
  id: string;
  entity_id: string;
  date: string; // ISO date
  score_0_100: number;
  category_scores: Record<string, number>;
  trend_basis: 'audit' | 'interpolated' | 'forecasted';
  created_at: string;
}

/**
 * Aggregate score trend for an entity over a time window.
 * Computes average score, min/max, and decay rate per dimension.
 *
 * @param entityId - The entity UUID
 * @param windowDays - Number of days to aggregate (default 7)
 * @returns Aggregated trend data
 */
export async function aggregateScoreTrend(
  entityId: string,
  windowDays = 7,
): Promise<{
  entity_id: string;
  window_days: number;
  avg_score: number;
  min_score: number;
  max_score: number;
  decay_rate_per_day: number;
  category_trends: Record<
    string,
    {
      avg: number;
      min: number;
      max: number;
      decay_rate_per_day: number;
    }
  >;
}> {
  const pool = getPool();

  const startDate = new Date();
  startDate.setDate(startDate.getDate() - windowDays);

  // Fetch audits in the window
  const { rows: audits } = await pool.query(
    `SELECT id, visibility_score, result, created_at
     FROM audits
     WHERE entity_id = $1
       AND created_at >= $2
     ORDER BY created_at ASC`,
    [entityId, startDate.toISOString()],
  );

  if (audits.length === 0) {
    return {
      entity_id: entityId,
      window_days: windowDays,
      avg_score: 0,
      min_score: 0,
      max_score: 0,
      decay_rate_per_day: 0,
      category_trends: {},
    };
  }

  // Compute overall trend
  const scores = audits.map((a) => Number(a.visibility_score || 0));
  const avgScore = scores.reduce((sum, s) => sum + s, 0) / scores.length;
  const minScore = Math.min(...scores);
  const maxScore = Math.max(...scores);

  // Compute decay rate (linear fit)
  let decayRatePerDay = 0;
  if (audits.length > 1) {
    const firstAudit = audits[0];
    const lastAudit = audits[audits.length - 1];
    const firstScore = Number(firstAudit.visibility_score || 0);
    const lastScore = Number(lastAudit.visibility_score || 0);
    const daysDiff = (new Date(lastAudit.created_at).getTime() - new Date(firstAudit.created_at).getTime()) / (1000 * 60 * 60 * 24);
    if (daysDiff > 0) {
      decayRatePerDay = (lastScore - firstScore) / daysDiff;
    }
  }

  // Aggregate category scores
  const categoryTrends: Record<string, { scores: number[]; dates: number[] }> = {};
  for (const audit of audits) {
    const result = audit.result || {};
    const categoryScores = (result.category_scores || {}) as Record<string, number>;
    const timestamp = new Date(audit.created_at).getTime();

    for (const [category, score] of Object.entries(categoryScores)) {
      if (!categoryTrends[category]) {
        categoryTrends[category] = { scores: [], dates: [] };
      }
      categoryTrends[category].scores.push(Number(score));
      categoryTrends[category].dates.push(timestamp);
    }
  }

  const categoryResults: Record<string, { avg: number; min: number; max: number; decay_rate_per_day: number }> = {};
  for (const [category, trend] of Object.entries(categoryTrends)) {
    const catAvg = trend.scores.reduce((sum, s) => sum + s, 0) / trend.scores.length;
    const catMin = Math.min(...trend.scores);
    const catMax = Math.max(...trend.scores);

    let catDecayRate = 0;
    if (trend.scores.length > 1) {
      const daysDiff = (trend.dates[trend.scores.length - 1] - trend.dates[0]) / (1000 * 60 * 60 * 24);
      if (daysDiff > 0) {
        catDecayRate = (trend.scores[trend.scores.length - 1] - trend.scores[0]) / daysDiff;
      }
    }

    categoryResults[category] = {
      avg: catAvg,
      min: catMin,
      max: catMax,
      decay_rate_per_day: catDecayRate,
    };
  }

  return {
    entity_id: entityId,
    window_days: windowDays,
    avg_score: avgScore,
    min_score: minScore,
    max_score: maxScore,
    decay_rate_per_day: decayRatePerDay,
    category_trends: categoryResults,
  };
}

/**
 * Interpolate missing score values for an entity between two dates.
 * Uses linear interpolation between audit points.
 *
 * @param entityId - The entity UUID
 * @param startDate - Start date (ISO format)
 * @param endDate - End date (ISO format)
 * @returns Array of interpolated trend records
 */
export async function interpolateMissingScores(
  entityId: string,
  startDate: string,
  endDate: string,
): Promise<ScoreTrendRecord[]> {
  const pool = getPool();

  // Fetch all audits in the range
  const { rows: audits } = await pool.query(
    `SELECT id, visibility_score, result, created_at
     FROM audits
     WHERE entity_id = $1
       AND created_at >= $2
       AND created_at <= $3
     ORDER BY created_at ASC`,
    [entityId, startDate, endDate],
  );

  if (audits.length === 0) return [];

  const trends: ScoreTrendRecord[] = [];

  // Add audit-based records
  for (const audit of audits) {
    const result = audit.result || {};
    trends.push({
      id: audit.id,
      entity_id: entityId,
      date: new Date(audit.created_at).toISOString().split('T')[0],
      score_0_100: Math.round(Number(audit.visibility_score || 0)),
      category_scores: (result.category_scores || {}) as Record<string, number>,
      trend_basis: 'audit',
      created_at: audit.created_at,
    });
  }

  // Interpolate gaps between audits
  for (let i = 0; i < audits.length - 1; i++) {
    const current = audits[i];
    const next = audits[i + 1];

    const currentDate = new Date(current.created_at);
    const nextDate = new Date(next.created_at);
    const currentScore = Number(current.visibility_score || 0);
    const nextScore = Number(next.visibility_score || 0);

    const daysDiff = (nextDate.getTime() - currentDate.getTime()) / (1000 * 60 * 60 * 24);

    // Only interpolate if gap is > 1 day
    if (daysDiff > 1) {
      const scoreDiff = nextScore - currentScore;
      const scorePerDay = scoreDiff / daysDiff;

      // Generate interpolated records for each day
      for (let day = 1; day < Math.floor(daysDiff); day++) {
        const interpDate = new Date(currentDate.getTime() + day * 24 * 60 * 60 * 1000);
        const interpScore = currentScore + scorePerDay * day;

        trends.push({
          id: `interp-${entityId}-${interpDate.toISOString().split('T')[0]}`,
          entity_id: entityId,
          date: interpDate.toISOString().split('T')[0],
          score_0_100: Math.round(interpScore),
          category_scores: {}, // Interpolation at category level would require per-category linear fit
          trend_basis: 'interpolated',
          created_at: new Date().toISOString(),
        });
      }
    }
  }

  return trends.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Persist score trends to the database.
 * Inserts score_trends records for analysis and forecasting.
 *
 * @param trends - Array of trend records to persist
 */
export async function persistScoreTrends(trends: ScoreTrendRecord[]): Promise<void> {
  if (trends.length === 0) return;

  const pool = getPool();

  for (const trend of trends) {
    await pool.query(
      `INSERT INTO score_trends (id, entity_id, date, score_0_100, category_scores, trend_basis, created_at)
       VALUES (gen_random_uuid(), $1, $2::date, $3, $4::jsonb, $5, NOW())
       ON CONFLICT DO NOTHING`,
      [
        trend.entity_id,
        trend.date,
        trend.score_0_100,
        JSON.stringify(trend.category_scores),
        trend.trend_basis,
      ],
    );
  }
}
