import { describe, expect, it } from 'vitest';
import { classifyAuditGaps, hostOfAuditUrl } from '../services/aloeGapClassifier.js';

describe('classifyAuditGaps', () => {
  it('counts stored recommendations into the four gap types', () => {
    const summary = classifyAuditGaps([
      { title: 'Add FAQPage schema', description: 'No JSON-LD found', evidence_ids: ['EV-1'] },
      { title: 'Fix H1 structure', description: 'Two H1 headings', evidence_ids: ['EV-2'] },
      { title: 'Clarify brand entity', description: 'Name differs across pages' },
    ]);
    const count = (t: string) => summary.by_type.find((g) => g.gap_type === t)?.count;
    expect(count('missing_schema')).toBe(1);
    expect(count('structure_missing')).toBe(1);
    expect(count('entity_confusion')).toBe(1);
    expect(count('weak_claims')).toBe(0);
    expect(summary.total_gaps).toBe(3);
    expect(summary.evidence_status).toBe('ledger_derived');
    expect(summary.by_type.find((g) => g.gap_type === 'missing_schema')?.evidence_ids).toEqual(['EV-1']);
  });

  it('reports no gaps, and says why, when the audit stored no recommendations', () => {
    for (const input of [undefined, null, [], 'nope', [{}], [{ title: '', description: '' }]]) {
      const summary = classifyAuditGaps(input);
      expect(summary.total_gaps).toBe(0);
      expect(summary.evidence_status).toBe('no_completed_audit_recommendations');
      expect(summary.by_type).toHaveLength(4);
    }
  });

  it('ignores missing title or description fields instead of matching "undefined"', () => {
    const summary = classifyAuditGaps([{ description: 'schema missing' }]);
    expect(summary.by_type.find((g) => g.gap_type === 'missing_schema')?.count).toBe(1);
    expect(summary.by_type.find((g) => g.gap_type === 'missing_schema')?.examples).toEqual([]);
  });
});

describe('hostOfAuditUrl', () => {
  it('returns the bare lower-case host', () => {
    expect(hostOfAuditUrl('https://WWW.AiVIS.biz/pricing')).toBe('aivis.biz');
    expect(hostOfAuditUrl('saashub.com/x')).toBe('saashub.com');
    expect(hostOfAuditUrl('')).toBeNull();
    expect(hostOfAuditUrl(null)).toBeNull();
    expect(hostOfAuditUrl('http://')).toBeNull();
  });
});
