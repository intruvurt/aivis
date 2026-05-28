import { describe, expect, it } from 'vitest';
import { computeTripleCheck, type ModelResult } from '../lib/scoring/tripleCheck.js';

const result = (model: string, score: number): ModelResult => ({
  model,
  score,
  elapsedMs: 25,
  rawResponse: JSON.stringify({ score }),
});

describe('computeTripleCheck', () => {
  it('computes consensus and stddev divergence from model scores', () => {
    const computed = computeTripleCheck([
      result('model-a', 0.8),
      result('model-b', 0.6),
      result('model-c', 0.7),
    ]);

    expect(computed.consensusScore).toBeCloseTo(0.7, 6);
    expect(computed.divergenceIndex).toBeCloseTo(Math.sqrt((0.1 ** 2 + 0.1 ** 2) / 3), 6);
    expect(computed.agreementLabel).toBe('moderate');
    expect(computed.perModel).toHaveLength(3);
  });

  it('derives conflict when model scores materially diverge', () => {
    const computed = computeTripleCheck([
      result('model-a', 0.95),
      result('model-b', 0.05),
    ]);

    expect(computed.divergenceIndex).toBeCloseTo(0.45, 6);
    expect(computed.agreementLabel).toBe('conflict');
  });

  it('rejects empty result sets', () => {
    expect(() => computeTripleCheck([])).toThrow('tripleCheck requires at least one model result');
  });
});
