export type VisibilityDriftMetrics = {
  latest_score: number;
  previous_score: number;
  drift_velocity: number;
  ema_score: number;
  volatility_stddev: number;
  z_score: number;
  drift_risk: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function stddev(values: number[]): number {
  if (values.length <= 1) return 0;
  const m = mean(values);
  const variance = values.reduce((sum, v) => sum + Math.pow(v - m, 2), 0) / values.length;
  return Math.sqrt(variance);
}

function ema(valuesOldestToNewest: number[], alpha = 0.5): number {
  if (valuesOldestToNewest.length === 0) return 0;
  let acc = valuesOldestToNewest[0];
  for (let i = 1; i < valuesOldestToNewest.length; i++) {
    acc = alpha * valuesOldestToNewest[i] + (1 - alpha) * acc;
  }
  return acc;
}

export function computeVisibilityDrift(scoresNewestToOldest: number[]): VisibilityDriftMetrics {
  const values = scoresNewestToOldest.map((v) => clamp(Number(v || 0), 0, 1));
  const latest = values[0] ?? 0;
  const previous = values[1] ?? latest;
  const velocity = Number((latest - previous).toFixed(4));

  const ordered = [...values].reverse();
  const emaScore = Number(ema(ordered, 0.55).toFixed(4));
  const sigma = stddev(values);
  const mu = mean(values);
  const z = sigma > 0 ? Number(((latest - mu) / sigma).toFixed(4)) : 0;

  const dropPenalty = clamp(-velocity, 0, 1);
  const volatilityPenalty = clamp(sigma * 2, 0, 1);
  const zPenalty = clamp((-z + 2) / 4, 0, 1);
  const risk = Number(clamp(dropPenalty * 0.5 + volatilityPenalty * 0.3 + zPenalty * 0.2, 0, 1).toFixed(4));

  return {
    latest_score: Number(latest.toFixed(4)),
    previous_score: Number(previous.toFixed(4)),
    drift_velocity: velocity,
    ema_score: emaScore,
    volatility_stddev: Number(sigma.toFixed(4)),
    z_score: z,
    drift_risk: risk,
  };
}
