import { describe, it, expect } from 'vitest';
import {
  buildOrganizationSchema,
  buildFounderPersonSchema,
  ORGANIZATION_ID,
  FOUNDER_ID,
} from './seoSchema.js';

describe('seoSchema - Founder Person & Organization Entity Linkage', () => {
  it('should include company authority profile URLs in Organization sameAs', () => {
    const orgSchema = buildOrganizationSchema();
    const sameAs = orgSchema.sameAs as string[];

    expect(sameAs).toContain('https://linkedin.com/company/aivis-cite-ledger');
    expect(sameAs).toContain('https://www.wikidata.org/wiki/Q140074484');
    // Personal founder profiles must not be on the Organization node.
    expect(sameAs).not.toContain('https://github.com/dobleduche');
    expect(sameAs).not.toContain('https://www.reddit.com/user/intruvurt');
  });

  it('should build founder Person schema with verified profile links', () => {
    const founder = buildFounderPersonSchema();

    expect(founder['@type']).toBe('Person');
    expect(founder['@id']).toBe(FOUNDER_ID);
    expect(founder.name).toBe('Ryan Mason');
    expect(founder.jobTitle).toBe('Founder, AiVIS Cite Ledger');
    expect(founder.email).toBe('founder@aivis.biz');
  });

  it('should include stronger founder sameAs profiles', () => {
    const founder = buildFounderPersonSchema();
    const sameAs = founder.sameAs as string[];

    expect(sameAs).toContain('https://x.com/dobleduche');
    expect(sameAs).toContain('https://linkedin.com/in/web4aidev');
    expect(sameAs).toContain('https://www.reddit.com/user/intruvurt');
    expect(sameAs).toContain('https://github.com/dobleduche');
  });

  it('should have proper founder ID anchoring', () => {
    const founder = buildFounderPersonSchema();
    const org = buildOrganizationSchema();

    expect(founder['@id']).toBe(FOUNDER_ID);
    expect(org.founder).toBeDefined();
    const founderInOrg = org.founder as Record<string, unknown>;
    expect(founderInOrg['@id']).toBe(FOUNDER_ID);
  });

  it('should maintain canonical entity IDs across schema modules', () => {
    const orgSchema = buildOrganizationSchema();
    const founderSchema = buildFounderPersonSchema();

    expect(orgSchema['@id']).toBe(ORGANIZATION_ID);
    expect(founderSchema['@id']).toBe(FOUNDER_ID);
  });
});
