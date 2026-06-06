import { describe, it, expect } from 'vitest';
import { aggregateDomainAudit, type AggregatorPageInput } from '../services/domainAudit/domainAggregator.js';
import type { GroundedFinding } from '../../../shared/types.js';

function finding(dimension: string, status: GroundedFinding['status']): GroundedFinding {
  return {
    dimension,
    dimensionLabel: dimension.replace(/_/g, ' '),
    weight: 10,
    status,
    statement: `${dimension} ${status}`,
    evidenceKeys: [dimension],
    values: {},
  };
}

function page(p: Partial<AggregatorPageInput> & { url: string }): AggregatorPageInput {
  return {
    isHomepage: false,
    weight: 1,
    score: 60,
    entityClarity: 50,
    findings: [],
    hasOrganization: false,
    hasSameAs: false,
    ...p,
  };
}

describe('domain aggregator', () => {
  const pages: AggregatorPageInput[] = [
    page({ url: 'https://acme.com/', isHomepage: true, weight: 3, score: 90, entityClarity: 95, hasOrganization: true, hasSameAs: true, brandName: 'Acme', organizationId: 'https://acme.com/#org', findings: [finding('schema_structured_data', 'present')] }),
    page({ url: 'https://acme.com/pricing', score: 40, hasOrganization: false, brandName: 'Acme', findings: [finding('schema_structured_data', 'missing')] }),
    page({ url: 'https://acme.com/about', score: 30, hasOrganization: true, brandName: 'Acme Inc', organizationId: 'https://acme.com/about#org', findings: [finding('schema_structured_data', 'missing')] }),
  ];

  it('weights the homepage heavier in the site score', () => {
    const s = aggregateDomainAudit('https://acme.com/', 'acme.com', pages);
    // Weighted: (90*3 + 40 + 30) / 5 = 68 → homepage pulls it up vs plain avg (53).
    expect(s.siteScore).toBe(68);
    expect(s.pagesScanned).toBe(3);
  });

  it('builds a heatmap with correct readiness buckets', () => {
    const s = aggregateDomainAudit('https://acme.com/', 'acme.com', pages);
    const home = s.heatmap.find((h) => h.isHomepage)!;
    expect(home.status).toBe('ready');
    expect(s.heatmap.find((h) => h.url.endsWith('/pricing'))!.status).toBe('partial');
    expect(s.heatmap.find((h) => h.url.endsWith('/about'))!.status).toBe('weak');
  });

  it('penalizes entity inconsistency (two brand names + two org @ids)', () => {
    const s = aggregateDomainAudit('https://acme.com/', 'acme.com', pages);
    expect(s.entityConsistency.brandNames).toContain('Acme');
    expect(s.entityConsistency.brandNames).toContain('Acme Inc');
    expect(s.entityConsistency.consistencyScore).toBeLessThan(100);
    expect(s.entityConsistency.issues.length).toBeGreaterThan(0);
  });

  it('rolls up the most common gap into site-level remediation', () => {
    const s = aggregateDomainAudit('https://acme.com/', 'acme.com', pages);
    const schemaRem = s.remediation.find((r) => /schema/i.test(r.title));
    expect(schemaRem).toBeTruthy();
    expect(schemaRem!.pages.length).toBeGreaterThanOrEqual(2);
    // Real copy-paste fix snippet is attached and references the target origin.
    expect(schemaRem!.fix).toBeTruthy();
    expect(schemaRem!.fix!.code).toContain('schema.org');
    expect(schemaRem!.fix!.code).toContain('acme.com/#organization');
  });

  it('is deterministic (identical input → identical summary)', () => {
    const a = aggregateDomainAudit('https://acme.com/', 'acme.com', pages);
    const b = aggregateDomainAudit('https://acme.com/', 'acme.com', pages);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('handles an all-failed run without throwing (no scanned pages)', () => {
    const failed = [page({ url: 'https://x.com/', isHomepage: true, score: null, entityClarity: null })];
    const s = aggregateDomainAudit('https://x.com/', 'x.com', failed);
    expect(s.siteScore).toBe(0);
    expect(s.pagesScanned).toBe(0);
  });
});
