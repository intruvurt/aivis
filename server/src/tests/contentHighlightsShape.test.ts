import { describe, expect, it } from 'vitest';
import { buildContentHighlightsFromEvidence } from '../services/audit/contentHighlights.js';

const ev = (key: string, category: string, status: string, value: unknown, notes: string[] = []) => ({
  evidence_id: `EV-${key}`, key, category, label: key, status, value, notes, confidence: 1,
});

describe('content highlights', () => {
  it('emits the ContentHighlight shape the report card renders, with evidence IDs', () => {
    const out = buildContentHighlightsFromEvidence([
      ev('title', 'meta', 'present', 'Acme Widgets'),
      ev('headings', 'content', 'partial', { h1: ['a', 'b'] }, ['Multiple H1 tags (2) - should be exactly one.']),
      ev('structured_data', 'schema', 'absent', null),
    ] as any);
    expect(out.map((h) => h.status)).toEqual(['missing', 'warning', 'good']);
    for (const h of out) {
      expect(typeof h.area).toBe('string');
      expect(h.source_id).toMatch(/^EV-/);
      expect(String(h.found).length).toBeGreaterThan(0);
    }
    expect(out[0].area).toBe('schema');
    expect(out[1]).toMatchObject({ area: 'heading', note: 'Multiple H1 tags (2) - should be exactly one.' });
    expect(out[2]).toMatchObject({ area: 'meta', found: 'title: Acme Widgets' });
  });

  it('drops items without an evidence ID and handles empty input', () => {
    expect(buildContentHighlightsFromEvidence([{ key: 'x', status: 'present' }] as any)).toEqual([]);
    expect(buildContentHighlightsFromEvidence([])).toEqual([]);
  });
});
