import { describe, it, expect } from 'vitest';
import {
  buildOrganizationSchema,
  buildFounderPersonSchema,
  ORGANIZATION_ID,
  FOUNDER_ID,
} from './seoSchema';

describe('seoSchema - Founder Person & Organization Entity Linkage', () => {
  it('should include founder profile URLs in Organization sameAs', () => {
    const orgSchema = buildOrganizationSchema();
    const sameAs = orgSchema.sameAs as string[];
    
    expect(sameAs).toContain('https://www.blogger.com/profile/08826677236640256910');
    expect(sameAs).toContain('https://www.indiehackers.com/AiVIS_biz');
  });

  it('should build founder Person schema with verified profile links', () => {
    const founder = buildFounderPersonSchema();
    
    expect(founder['@type']).toBe('Person');
    expect(founder['@id']).toBe(FOUNDER_ID);
    expect(founder.name).toBe('Ryan Mason');
    expect(founder.jobTitle).toBe('Founder & Technical Lead');
  });

  it('should include Blogger and Indie Hackers profiles in founder sameAs', () => {
    const founder = buildFounderPersonSchema();
    const sameAs = founder.sameAs as string[];
    
    expect(sameAs).toContain('https://www.blogger.com/profile/08826677236640256910');
    expect(sameAs).toContain('https://www.indiehackers.com/AiVIS_biz');
    expect(sameAs).toContain('https://twitter.com/dobleduche');
    expect(sameAs).toContain('https://www.linkedin.com/in/web4aidev');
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
