import { modelWeights } from './aiProviders.js';

export type SynthesisInput = {
  model: string;
  score: number;
};

export type SynthesisResult<T extends SynthesisInput> = {
  consensusScore: number;
  divergenceIndex: number;
  agreementLabel: 'strong' | 'moderate' | 'weak' | 'contested';
  weightedResults: T[];
};

const DEFAULT_MODEL_WEIGHT = 0.5;

function getModelWeight(model: string): number {
  return (
    (modelWeights as Record<string, number>)[model] ?? DEFAULT_MODEL_WEIGHT
  );
}

function deriveAgreementLabel(
  divergenceIndex: number,
): SynthesisResult<SynthesisInput>['agreementLabel'] {
  if (divergenceIndex <= 0.08) return 'strong';
  if (divergenceIndex <= 0.18) return 'moderate';
  if (divergenceIndex <= 0.32) return 'weak';
  return 'contested';
}

export function synthesizeResults<T extends SynthesisInput>(
  results: T[],
): SynthesisResult<T> {
  if (results.length === 0) {
    return {
      consensusScore: 0,
      divergenceIndex: 1,
      agreementLabel: 'contested',
      weightedResults: [],
    };
  }

  const weighted = results.map((result) => ({
    result,
    weight: getModelWeight(result.model),
  }));
  const totalWeight =
    weighted.reduce((sum, item) => sum + item.weight, 0) || results.length;
  const consensusScore = weighted.reduce(
    (sum, item) => sum + item.result.score * (item.weight / totalWeight),
    0,
  );
  const maxDelta = results.reduce(
    (max, result) => Math.max(max, Math.abs(result.score - consensusScore)),
    0,
  );

  return {
    consensusScore: Math.round(consensusScore * 10_000) / 10_000,
    divergenceIndex: Math.round(maxDelta * 10_000) / 10_000,
    agreementLabel: deriveAgreementLabel(maxDelta),
    weightedResults: results,
  };
}
