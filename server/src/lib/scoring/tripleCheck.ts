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
  const consensusScore = scores.reduce((a, b) => a + b, 0) / scores.length;

  const variance = scores.reduce((acc, s) => acc + Math.pow(s - consensusScore, 2), 0) / scores.length;
  const divergenceIndex = Math.sqrt(variance); // stddev, 0–1

  let agreementLabel: TripleCheckResult['agreementLabel'];
  if (divergenceIndex < 0.05) agreementLabel = 'strong';
  else if (divergenceIndex < 0.15) agreementLabel = 'moderate';
  else if (divergenceIndex < 0.30) agreementLabel = 'weak';
  else agreementLabel = 'conflict';

  return { consensusScore, divergenceIndex, agreementLabel, perModel: results };
}
