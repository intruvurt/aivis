import { describe, expect, it } from 'vitest';
import { normalizeAuditStage } from './auditStages';

describe('normalizeAuditStage', () => {
  it('maps every worker progress stage onto a pipeline key, in order', () => {
    const worker = [
      'incremental_diff',
      'crawl',
      'entity_discovery',
      'evidence',
      'score',
      'validate',
      'ledger',
      'entity_profile',
      'answer_presence',
      'gap_diagnostic',
      'persist',
    ];
    const pipeline = [
      'dns',
      'crawl',
      'extract',
      'schema',
      'technical',
      'security',
      'ai1',
      'ai2',
      'ai3',
      'compile',
      'finalize',
    ];
    const mapped = worker.map(normalizeAuditStage);
    mapped.forEach((key) => expect(pipeline).toContain(key));
    const ranks = mapped.map((key) => pipeline.indexOf(key));
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
  });

  it('leaves pipeline keys and unknown names unchanged', () => {
    expect(normalizeAuditStage('ai1')).toBe('ai1');
    expect(normalizeAuditStage('connecting')).toBe('connecting');
  });
});
