import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { resolveSyntheticLabels, SYNTHETIC_LABELS } from './syntheticLabels';

describe('resolveSyntheticLabels', () => {
  it('keeps SYNTHETIC_LABELS identical to the shared contract', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const shared = readFileSync(resolve(here, '../../../shared/types/index.ts'), 'utf8');
    for (const label of SYNTHETIC_LABELS) expect(shared).toContain(`'${label}'`);
    expect([...SYNTHETIC_LABELS]).toEqual([
      'SYNTHETIC',
      'NOT SUITABLE FOR SCORING',
      'NOT INCLUDED IN LEDGER',
    ]);
  });

  it('passes server provenance labels through verbatim', () => {
    const info = resolveSyntheticLabels({
      provenance: {
        provenance: 'SYNTHETIC',
        labels: [...SYNTHETIC_LABELS],
        synthetic_reason: 'AI providers unavailable; deterministic fallback result',
      },
    });
    expect(info?.labels).toEqual([...SYNTHETIC_LABELS]);
    expect(info?.reason).toContain('deterministic fallback');
  });

  it('returns null for clean production results', () => {
    expect(
      resolveSyntheticLabels({
        provenance: { provenance: 'PRODUCTION', labels: [] },
        score_source: 'evidence',
      })
    ).toBeNull();
    expect(resolveSyntheticLabels({ score_source: 'evidence' })).toBeNull();
    expect(resolveSyntheticLabels(null)).toBeNull();
  });

  it('labels legacy fallback payloads that predate provenance', () => {
    expect(resolveSyntheticLabels({ score_source: 'deterministic_fallback' })?.labels).toEqual([
      ...SYNTHETIC_LABELS,
    ]);
    expect(
      resolveSyntheticLabels({ analysis_integrity: { mode: 'deterministic-fallback' } })?.labels
    ).toEqual([...SYNTHETIC_LABELS]);
    expect(resolveSyntheticLabels({ fallback: true })?.labels).toEqual([...SYNTHETIC_LABELS]);
  });

  it('labels a SYNTHETIC stamp even if its labels array is missing', () => {
    expect(resolveSyntheticLabels({ provenance: { provenance: 'SYNTHETIC' } })?.labels).toEqual([
      ...SYNTHETIC_LABELS,
    ]);
  });
});
