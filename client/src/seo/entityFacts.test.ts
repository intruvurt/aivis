import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import ENTITY_FACTS from './entityFacts.json';
import { buildOrganizationSchema, FOUNDER_ID, ORGANIZATION_ID } from '../lib/seoSchema.js';
import { landingSchema } from './schemaRegistry.js';

/**
 * Every Organization node that shares the @id https://aivis.biz/#organization
 * must state the same identity facts. When copies disagree (different founding
 * dates, founder @ids or sameAs lists), knowledge graphs merge the conflicts
 * and models fall back to other entities with a similar name.
 */

const CLIENT_ROOT = resolve(__dirname, '../..');
const read = (rel: string) => readFileSync(resolve(CLIENT_ROOT, rel), 'utf8');

// Personal profiles of the founder. They belong on the Person node only.
const PERSONAL_PROFILES = [
  'https://github.com/dobleduche',
  'https://www.reddit.com/user/intruvurt',
  'https://x.com/dobleduche',
  'https://linkedin.com/in/web4aidev',
  'https://www.linkedin.com/in/web4aidev',
  'https://bsky.app/profile/intruvurt.bsky.social',
];

function staticOrganizationNode(): Record<string, any> {
  const html = read('index.html');
  const blocks = [
    ...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g),
  ];
  for (const [, body] of blocks) {
    const parsed = JSON.parse(body);
    const nodes = Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed];
    const org = nodes.find(
      (n: any) => n['@type'] === 'Organization' && n['@id'] === ORGANIZATION_ID
    );
    if (org) return org;
  }
  throw new Error('index.html has no static Organization node');
}

function landingOrganizationNode(): Record<string, any> {
  const org = (landingSchema['@graph'] as unknown as any[]).find(
    (n) => n['@type'] === 'Organization'
  );
  if (!org) throw new Error('landingSchema has no Organization node');
  return org;
}

describe('entityFacts: one consistent Organization identity', () => {
  const sources: Array<[string, () => Record<string, any>]> = [
    ['index.html static graph', staticOrganizationNode],
    ['seoSchema.buildOrganizationSchema', () => buildOrganizationSchema() as Record<string, any>],
    ['schemaRegistry.landingSchema', landingOrganizationNode],
  ];

  it.each(sources)('%s matches the canonical facts', (_label, get) => {
    const org = get();
    expect(org['@id']).toBe(ENTITY_FACTS.id);
    expect(org.name).toBe(ENTITY_FACTS.name);
    // No registered legal entity yet: legalName must stay off until it exists.
    expect(org.legalName).toBeUndefined();
    expect(org.alternateName).toEqual(ENTITY_FACTS.alternateName);
    expect(org.url).toBe(ENTITY_FACTS.url);
    expect(org.foundingDate).toBe(ENTITY_FACTS.foundingDate);
    expect(org.disambiguatingDescription).toBe(ENTITY_FACTS.disambiguatingDescription);
    expect(org.founder?.['@id']).toBe(FOUNDER_ID);
    expect(org.sameAs).toEqual(ENTITY_FACTS.sameAs);
  });

  it('keeps founder personal profiles and self-links off the Organization sameAs', () => {
    for (const url of PERSONAL_PROFILES) expect(ENTITY_FACTS.sameAs).not.toContain(url);
    expect(ENTITY_FACTS.sameAs.some((u) => u.startsWith('https://aivis.biz'))).toBe(false);
  });

  it('names every not-affiliated domain in the disambiguating description', () => {
    for (const domain of ENTITY_FACTS.notAffiliatedWith) {
      expect(ENTITY_FACTS.disambiguatingDescription).toContain(domain);
    }
    expect(ENTITY_FACTS.disambiguatingDescription).toContain(ENTITY_FACTS.domain);
  });

  it('shows the statement as visible text and as an FAQ answer in index.html', () => {
    const html = read('index.html');
    const body = html.slice(html.indexOf('<body'));
    expect(body).toContain(ENTITY_FACTS.disambiguatingDescription);
    expect(html).toContain(
      'Is AiVIS Cite Ledger (aivis.biz) the same as other companies named Aivis?'
    );
  });

  it('publishes the statement in llms.txt', () => {
    expect(read('public/llms.txt')).toContain(ENTITY_FACTS.disambiguatingDescription);
  });

  it('prerender script reads the canonical facts instead of hardcoding them', () => {
    const script = read('scripts/prerender-routes.mjs');
    expect(script).toContain('src/seo/entityFacts.json');
    expect(script).not.toMatch(/legalName: 'AiVIS Cite Ledger'/);
    expect(script).not.toMatch(/foundingDate: '20\d\d/);
  });
});
