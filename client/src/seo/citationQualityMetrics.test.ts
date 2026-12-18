import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import DOC from './citationQualityMetrics.json';

/**
 * The citation quality metrics page publishes definitions that AI engines are
 * meant to cite. These checks keep the content honest:
 * - every metric has a definition, formula, scale and data status;
 * - the composite weights add up to 100%;
 * - a metric marked "live" is backed by code that actually computes it.
 */

const REPO_ROOT = resolve(__dirname, '../../..');
const readServer = (rel: string) => readFileSync(resolve(REPO_ROOT, 'server/src', rel), 'utf8');

const EXPECTED_METRICS = [
  'citation-precision',
  'citation-recall',
  'claim-fidelity',
  'attribution-correctness',
  'source-explicitness',
  'citation-readiness-score',
  'citation-frequency',
  'mention-inclusion-rate',
  'attribute-accuracy-score',
  'ai-share-of-voice',
  'share-of-citation',
  'brand-recommendation-rate',
  'visibility-trend-index',
];

// Live metric id -> [server file, snippet proving the metric is computed there].
const LIVE_SOURCES: Record<string, [string, string]> = {
  'mention-inclusion-rate': ['services/citationTester.ts', 'mention_rate:'],
  'share-of-citation': ['services/answerPresenceService.ts', 'citation_share:'],
};

const percentWeights = (formula: string) =>
  [...formula.matchAll(/(\d+)%/g)].map((m) => Number(m[1]));

// AI-SOV is computed in answerPresenceService, but the AI answer path hard-codes
// competitor mentions to 0, so it reads 100% whenever the brand is named. It
// stays "defined" until competitor mentions are counted.

describe('citation quality metrics content', () => {
  it('defines all 13 metrics once, each with every field filled in', () => {
    expect(DOC.metrics.map((m) => m.id)).toEqual(EXPECTED_METRICS);
    const layerIds = new Set(DOC.layers.map((l) => l.id));
    for (const m of DOC.metrics) {
      for (const field of ['name', 'definition', 'formula', 'scale', 'statusNote'] as const) {
        expect(m[field].trim().length, `${m.id}.${field}`).toBeGreaterThan(5);
      }
      expect(layerIds.has(m.layer), `${m.id} layer`).toBe(true);
      expect(['live', 'defined']).toContain(m.status);
    }
  });

  it('keeps values out of the definitions; values live only in results', () => {
    const text = JSON.stringify({ metrics: DOC.metrics, grade: DOC.grade, faq: DOC.faq });
    expect(text).not.toMatch(/\b(scored|scores|averages?)\s+\d+(\.\d+)?\s*(%|\/100)/i);
  });

  it('per-engine results add up', () => {
    for (const e of DOC.results.engines) {
      expect(e.named, e.engine).toBeLessThanOrEqual(e.answered);
      expect(e.mir, e.engine).toBe(`${Math.round((100 * e.named) / e.answered)}%`);
    }
    expect(DOC.results.columns).toHaveLength(5);
  });

  it('CRS and grade weights add up to 100%', () => {
    const crs = DOC.metrics.find((m) => m.id === 'citation-readiness-score')!;
    // The CRS formula ends with "rescaled to add up to 100%", so take the first six.
    const crsWeights = percentWeights(crs.formula).slice(0, 6);
    expect(crsWeights).toEqual([10, 15, 15, 15, 25, 20]);
    expect(crsWeights.reduce((a, b) => a + b, 0)).toBe(100);
    const gradeWeights = percentWeights(DOC.grade.formula);
    expect(gradeWeights).toEqual([40, 20, 15, 15, 10]);
    expect(gradeWeights.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('marks a metric live only where server code computes it', () => {
    const live = DOC.metrics.filter((m) => m.status === 'live').map((m) => m.id);
    expect(live.sort()).toEqual(Object.keys(LIVE_SOURCES).sort());
    for (const [id, [file, snippet]] of Object.entries(LIVE_SOURCES)) {
      expect(readServer(file), `${id} in ${file}`).toContain(snippet);
    }
  });

  it('has FAQ answers that name the same live metrics', () => {
    const faq = DOC.faq.find((f) => f.question.includes('measured from live'))!;
    for (const m of DOC.metrics.filter((x) => x.status === 'live')) {
      const shortName = m.name.replace(/\s*\(.*\)$/, '');
      expect(faq.answer).toContain(shortName);
    }
  });
});
