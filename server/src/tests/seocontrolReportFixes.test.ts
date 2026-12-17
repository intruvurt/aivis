import { describe, expect, it } from 'vitest';
import { evaluateRules } from '../services/audit/ruleEngine.js';

// seocontrol.app public report, 17 Dec 2026: JSON-LD had MobileApplication +
// Offer, yet EC01 "No Product JSON-LD schema" fired as a critical −15 finding.
const ev = (key: string, value: unknown) => ({ key, value, status: 'present' }) as any;

describe('SoftwareApplication subtypes count as product schema (seocontrol.app)', () => {
  const run = (types: string[]) =>
    evaluateRules(
      [
        ev('ecommerce_platform', { isEcommerce: true }),
        ev('product_schema', { present: false, types: [] }),
        ev('structured_data', { uniqueTypes: types }),
      ],
      0,
    ).find((r) => r.ruleId === 'EC01');

  it('passes EC01 for MobileApplication and WebApplication', () => {
    expect(run(['WebSite', 'MobileApplication', 'Offer'])?.passed).toBe(true);
    expect(run(['WebApplication'])?.passed).toBe(true);
  });

  it('still fails EC01 with no product or software type', () => {
    expect(run(['WebSite', 'FAQPage'])?.passed).toBe(false);
  });
});
