/**
 * E2E finding (2026-12-15): auditing github.com named the entity
 * "GitHub · Change is constant. GitHub keeps you ahead. · GitHub" because
 * og:title won over og:site_name. Priority per server/AGENTS.md: JSON-LD
 * Organization, og:site_name, metadata, hostname.
 */
import { describe, expect, it } from 'vitest';
import { resolveEntityName } from '../services/entityDiscoveryService.js';

const scrape = (data: Record<string, unknown>, url = 'https://github.com/') => ({ url, data }) as any;

describe('resolveEntityName', () => {
  it('prefers og:site_name over a slogan-bearing og:title', () => {
    expect(
      resolveEntityName(
        scrape({
          title: 'GitHub · Change is constant. GitHub keeps you ahead. · GitHub',
          meta: { ogTitle: 'GitHub · Change is constant. GitHub keeps you ahead.', ogSiteName: 'GitHub' },
        }),
      ),
    ).toBe('GitHub');
  });

  it('uses the first title segment when there is no site name', () => {
    expect(resolveEntityName(scrape({ title: 'GitHub · Change is constant.', meta: { ogTitle: 'x' } }))).toBe('GitHub');
    expect(resolveEntityName(scrape({ title: 'Acme | Best widgets', meta: {} }))).toBe('Acme');
  });

  it('keeps hyphenated brand names whole', () => {
    expect(resolveEntityName(scrape({ title: 'Coca-Cola - Refresh the world', meta: {} }))).toBe('Coca-Cola');
  });

  it('JSON-LD Organization still wins', () => {
    expect(
      resolveEntityName(
        scrape({ structuredData: { entities: [{ type: 'Organization', name: 'GitHub, Inc.' }] }, meta: { ogSiteName: 'GitHub' } }),
      ),
    ).toBe('GitHub, Inc.');
  });
});
