export interface CpernRewardInput {
  currentSimulationScore: number;
  driftIndex: number;
  crossPageCoherence: number;
  citationProbability: number;
  queryCoverage: number;
}

/**
 * Composite RL Reward for Cross-Page Embedding Reinforcement
 * Goal: Maximize long-term visibility while penalizing drift
 */
export function computeCpernReward(input: CpernRewardInput): number {
  const {
    currentSimulationScore = 0,
    driftIndex = 0,
    crossPageCoherence = 0.5,
    citationProbability = 0,
    queryCoverage = 0,
  } = input;

  const visibilityTerm = currentSimulationScore * 0.45;
  const stabilityTerm = (1 - driftIndex) * 0.25;
  const coherenceTerm = crossPageCoherence * 0.15;
  const authorityTerm = citationProbability * 0.1;
  const coverageTerm = queryCoverage * 0.05;

  let reward = visibilityTerm + stabilityTerm + coherenceTerm + authorityTerm + coverageTerm;

  if (currentSimulationScore > 0.75 && driftIndex < 0.1) {
    reward += 0.15;
  }

  if (currentSimulationScore < 0.3) {
    reward -= 0.25;
  }

  return Math.max(-1, Math.min(1, reward));
}
