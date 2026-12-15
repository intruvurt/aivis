import { describe, expect, it } from 'vitest';
import { buildEvidenceRecords } from '../services/audit/contentHighlights.js';

describe('buildEvidenceRecords', () => {
  it('keeps the collected value, notes and source for each evidence item', () => {
    const [rec] = buildEvidenceRecords([
      {
        evidence_id: 'ev_h1',
        key: 'headings',
        label: 'Headings',
        category: 'content',
        status: 'present',
        value: { h1: ['Just Do It'], h1_rendered: ['Just Do It', 'NikeAI'], h1_source: 'raw_html' },
        notes: ['Rendered page has 2 H1s; raw HTML has 1.'],
        source: 'https://www.nike.com/',
      },
    ]);
    expect(rec.evidence_id).toBe('ev_h1');
    expect(rec.value).toEqual({ h1: ['Just Do It'], h1_rendered: ['Just Do It', 'NikeAI'], h1_source: 'raw_html' });
    expect(rec.notes).toHaveLength(1);
    expect(rec.source).toBe('https://www.nike.com/');
  });

  it('drops items without an evidence id and bad input', () => {
    expect(buildEvidenceRecords([{ key: 'x', value: 1 }])).toEqual([]);
    expect(buildEvidenceRecords(undefined as any)).toEqual([]);
  });

  it('bounds long strings, long lists, deep objects and the record count', () => {
    const [rec] = buildEvidenceRecords([
      {
        evidence_id: 'ev_big',
        key: 'big',
        value: { text: 'a'.repeat(1000), list: Array.from({ length: 50 }, (_, i) => i), deep: { a: { b: { c: 1 } } } },
        notes: ['1', '2', '3', '4', '5', '6', '7'],
      },
    ]);
    const v = rec.value as any;
    expect(v.text.length).toBe(301);
    expect(v.list).toHaveLength(20);
    expect(v.deep.a).toBe('[object]');
    expect(rec.notes).toHaveLength(5);
    const many = buildEvidenceRecords(Array.from({ length: 120 }, (_, i) => ({ evidence_id: `ev_${i}`, key: 'k' })));
    expect(many).toHaveLength(80);
  });
});
