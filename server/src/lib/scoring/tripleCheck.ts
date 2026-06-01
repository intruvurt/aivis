import { modelWeights } from '../../services/aiProviders.js';

export interface ModelResult {
  model: string;
  score: number;        // 0–1
  elapsedMs: number;
  rawResponse: string;
}

/** Per-model trust weight; unknown models default to 1.0 (equal vote). */
function weightFor(model: string): number {
  const w = (modelWeights as Record<string, number>)[model];
  return typeof w === 'number' && w > 0 ? w : 1.0;
}

export interface TripleCheckResult {
  consensusScore: number;
  divergenceIndex: number;
  agreementLabel: 'strong' | 'moderate' | 'weak' | 'conflict';
  perModel: ModelResult[];
}

export function computeTripleCheck(results: ModelResult[]): TripleCheckResult {
  if (results.length === 0) throw new Error('tripleCheck requires at least one model result');

  const scores = results.map(r => r.score);

  // WEIGHTED score consensus — Σ(score·weight)/Σ(weight) — so stronger models
  // (e.g. Claude Sonnet 4.5 = 1.0) carry more influence than the fast backstops.
  // This makes the public "weighted score consensus" claim accurate; with unknown
  // models (all weight 1.0) it reduces to a simple mean.
  const totalWeight = results.reduce((acc, r) => acc + weightFor(r.model), 0) || 1;
  const consensusScore = results.reduce((acc, r) => acc + r.score * weightFor(r.model), 0) / totalWeight;

  // Divergence stays an UNWEIGHTED dispersion of raw scores — it measures how much
  // the models disagreed, independent of how much we trust each one.
  const variance = scores.reduce((acc, s) => acc + Math.pow(s - consensusScore, 2), 0) / scores.length;
  const divergenceIndex = Math.sqrt(variance); // stddev, 0–1

  let agreementLabel: TripleCheckResult['agreementLabel'];
  if (divergenceIndex < 0.05) agreementLabel = 'strong';
  else if (divergenceIndex < 0.15) agreementLabel = 'moderate';
  else if (divergenceIndex < 0.30) agreementLabel = 'weak';
  else agreementLabel = 'conflict';

  return { consensusScore, divergenceIndex, agreementLabel, perModel: results };
}
