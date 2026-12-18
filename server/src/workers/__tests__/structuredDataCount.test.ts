import { describe, expect, it } from 'vitest';
import { structuredDataCount } from '../structuredDataCount';

describe('structuredDataCount', () => {
  it('reads jsonLdCount, the field the scraper actually sets', () => {
    expect(structuredDataCount({ jsonLdCount: 8, uniqueTypes: ['Organization'] })).toBe(8);
  });
  it('still accepts an items array', () => {
    expect(structuredDataCount({ items: [{}, {}] })).toBe(2);
  });
  it('returns 0 for missing or invalid data', () => {
    expect(structuredDataCount(undefined)).toBe(0);
    expect(structuredDataCount({ jsonLdCount: 'x' })).toBe(0);
    expect(structuredDataCount({ jsonLdCount: -3 })).toBe(0);
  });
});
