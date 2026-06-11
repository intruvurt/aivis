/**
 * Score Decay Forecaster Service
 *
 * Fits exponential decay curves to historical audit data and predicts
 * future score trajectories. Triggers preemptive audits when decay is
 * projected to exceed thresholds.
 *
 * Part of the longitudinal persistence/decay tracking moat.
 */

import { getPool } from './postgresql.js';

export interface DecayForecast {
  entity_id: string;
  forecast_date: string; // ISO date
  predicted_score: number;
  confidence: number; // 0-1
  decay_factors: Record<string, unknown>;
  base_score: number;
  decay_rate: number; // Per day
  lookback_days: number;
}

/**
 * Fit exponential decay model to historical audit scores.
 * Model: score(t) = base_score * exp(-decay_rate * t)
 *
 * @param entityId - The entity UUID
 * @param lookbackDays - Number of days of history to use (default 90)
 * @returns Decay model parameters or null if insufficient data
 */
export async function fitExponentialDecayModel(
  entityId: string,
  lookbackDays = 90,
): Promise<{ base_score: number; decay_rate: number; r_squared: number } | null> {
  const pool = getPool();

  const startDate = new Date();
  startDate.setDate(startDate.getDate() - lookbackDays);

  // Fetch audits
  const { rows: audits } = await pool.query(
    `SELECT id, visibility_score, created_at
     FROM audits
     WHERE entity_id = $1
       AND created_at >= $2
     ORDER BY created_at ASC`,
    [entityId, startDate.toISOString()],
  );

  if (audits.length < 3) return null; // Need at least 3 points for meaningful fit

  // Prepare data: (time_days, score) pairs
  const dataPoints: Array<[number, number]> = [];
  const firstDate = new Date(audits[0].created_at).getTime();

  for (const audit of audits) {
    const days = (new Date(audit.created_at).getTime() - firstDate) / (1000 * 60 * 60 * 24);
    const score = Number(audit.visibility_score || 0);
    dataPoints.push([days, Math.max(score, 1)]); // Avoid log(0)
  }

  // Fit exponential decay using log transformation
  // ln(score) = ln(base) - decay_rate * days
  // This becomes a linear regression: y = a - b*x
  // where y = ln(score), x = days, a = ln(base), b = decay_rate

  const logDataPoints = dataPoints.map(([x, y]) => [x, Math.log(y)]);

  const n = logDataPoints.length;
  const sumX = logDataPoints.reduce((sum, [x]) => sum + x, 0);
  const sumY = logDataPoints.reduce((sum, [_, y]) => sum + y, 0);
  const sumXY = logDataPoints.reduce((sum, [x, y]) => sum + x * y, 0);
  const sumX2 = logDataPoints.reduce((sum, [x]) => sum + x * x, 0);

  const denominator = n * sumX2 - sumX * sumX;
  if (denominator === 0) return null; // Degenerate case

  const b = (n * sumXY - sumX * sumY) / denominator; // decay_rate (slope magnitude)
  const a = (sumY - b * sumX) / n; // ln(base)

  const base_score = Math.exp(a);
  const decay_rate = Math.abs(b); // Positive value

  // Compute R² for confidence
  const meanY = sumY / n;
  const ssTotal = logDataPoints.reduce((sum, [_, y]) => sum + Math.pow(y - meanY, 2), 0);
  const ssResidual = logDataPoints.reduce((sum, [x, y]) => {
    const predicted = a - b * x;
    return sum + Math.pow(y - predicted, 2);
  }, 0);

  const r_squared = 1 - ssResidual / ssTotal;

  return {
    base_score,
    decay_rate,
    r_squared,
  };
}

/**
 * Forecast score at a specific future date.
 *
 * @param entityId - The entity UUID
 * @param forecastDate - Date to forecast for (ISO format)
 * @param lookbackDays - Days of history for model fitting (default 90)
 * @returns Forecast record or null if insufficient data
 */
export async function forecastScoreDecay(
  entityId: string,
  forecastDate: string,
  lookbackDays = 90,
): Promise<DecayForecast | null> {
  const model = await fitExponentialDecayModel(entityId, lookbackDays);
  if (!model) return null;

  const pool = getPool();

  // Get the most recent audit as reference
  const { rows: recentAudits } = await pool.query(
    `SELECT created_at FROM audits WHERE entity_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [entityId],
  );

  if (!recentAudits[0]) return null;

  const referenceDate = new Date(recentAudits[0].created_at).getTime();
  const forecastDateTime = new Date(forecastDate).getTime();
  const daysAhead = (forecastDateTime - referenceDate) / (1000 * 60 * 60 * 24);

  // Apply decay model
  const predictedScore = model.base_score * Math.exp(-model.decay_rate * daysAhead);

  // Confidence decreases with forecast distance
  const maxForecastDays = 365; // Cap confidence decay at 1 year
  const confidenceFactor = Math.max(0.3, 1 - daysAhead / maxForecastDays);
  const confidence = model.r_squared * confidenceFactor;

  return {
    entity_id: entityId,
    forecast_date: forecastDate,
    predicted_score: Math.max(0, Math.min(100, predictedScore)),
    confidence: Math.max(0, Math.min(1, confidence)),
    decay_factors: {
      model_type: 'exponential',
      r_squared: model.r_squared,
      base_score: model.base_score,
      decay_rate: model.decay_rate,
      forecast_days_ahead: daysAhead,
      lookback_days: lookbackDays,
    },
    base_score: model.base_score,
    decay_rate: model.decay_rate,
    lookback_days: lookbackDays,
  };
}

/**
 * Forecast score decay for multiple dates (e.g., next 30 days).
 *
 * @param entityId - The entity UUID
 * @param daysAhead - Number of days to forecast (default 30)
 * @param stepDays - Interval between forecast points (default 1)
 * @returns Array of forecasts
 */
export async function forecastScoreDecayTrajectory(
  entityId: string,
  daysAhead = 30,
  stepDays = 1,
): Promise<DecayForecast[]> {
  const forecasts: DecayForecast[] = [];
  const today = new Date();

  for (let day = stepDays; day <= daysAhead; day += stepDays) {
    const forecastDate = new Date(today.getTime() + day * 24 * 60 * 60 * 1000);
    const forecast = await forecastScoreDecay(entityId, forecastDate.toISOString().split('T')[0]);

    if (forecast) {
      forecasts.push(forecast);
    }
  }

  return forecasts;
}

/**
 * Determine if a preemptive audit should be scheduled based on forecast.
 *
 * @param entityId - The entity UUID
 * @param decayThresholdPoints - Point drop threshold for alert (default 10)
 * @param timeWindowDays - Window for prediction (default 7)
 * @returns true if decay is predicted to exceed threshold
 */
export async function shouldSchedulePreemptiveAudit(
  entityId: string,
  decayThresholdPoints = 10,
  timeWindowDays = 7,
): Promise<boolean> {
  const pool = getPool();

  // Get current score
  const { rows: currentAudits } = await pool.query(
    `SELECT visibility_score FROM audits WHERE entity_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [entityId],
  );

  if (!currentAudits[0]) return false;

  const currentScore = Number(currentAudits[0].visibility_score || 0);

  // Forecast for the time window
  const futureDate = new Date();
  futureDate.setDate(futureDate.getDate() + timeWindowDays);

  const forecast = await forecastScoreDecay(entityId, futureDate.toISOString().split('T')[0]);
  if (!forecast) return false;

  // Check if predicted decay exceeds threshold
  const predictedDecay = currentScore - forecast.predicted_score;
  return predictedDecay >= decayThresholdPoints && forecast.confidence > 0.5;
}

/**
 * Persist decay forecasts to the database.
 *
 * @param forecast - Decay forecast to persist
 */
export async function persistDecayForecast(forecast: DecayForecast): Promise<void> {
  const pool = getPool();

  await pool.query(
    `INSERT INTO decay_forecasts (id, entity_id, forecast_date, predicted_score, confidence, decay_factors, created_at)
     VALUES (gen_random_uuid(), $1, $2::date, $3, $4, $5::jsonb, NOW())
     ON CONFLICT DO NOTHING`,
    [
      forecast.entity_id,
      forecast.forecast_date,
      forecast.predicted_score,
      forecast.confidence,
      JSON.stringify(forecast.decay_factors),
    ],
  );
}
