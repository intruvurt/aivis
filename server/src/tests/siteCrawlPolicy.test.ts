import { describe, expect, it } from 'vitest';
import { TIER_LIMITS } from '@aivis/shared-types/server';
import {
  bareHost,
  clampDepth,
  clampPageCap,
  decideCrawlTrialQuota,
  parseDiscoveryMethod,
  parseUserCrawlOptions,
  resolveCrawlEntitlement,
  resolveRootUrl,
  rootMatchesSite,
  TRIAL_CRAWLS_PER_WEEK,
  TRIAL_CRAWLS_TOTAL,
} from '../services/siteCrawl/siteCrawlPolicy.js';
import { robotsPathToRegExp, isAllowedByRobots } from '../services/siteCrawl/urlDiscovery.js';

const DAY = 24 * 60 * 60 * 1000;
const now = new Date('2026-12-18T12:00:00Z');
const inDays = (d: number) => new Date(now.getTime() + d * DAY).toISOString();

describe('AI Site Crawl entitlement', () => {
  it('is closed below Alignment', () => {
    for (const tier of ['observer', 'starter']) {
      const ent = resolveCrawlEntitlement({ tier }, now);
      expect(ent.allowed).toBe(false);
      expect(ent.pageCap).toBe(0);
      expect(ent.code).toBe('TIER_INSUFFICIENT');
    }
    expect(resolveCrawlEntitlement(null, now).allowed).toBe(false);
  });

  it('gives paid tiers their full pagesPerScan cap', () => {
    expect(resolveCrawlEntitlement({ tier: 'alignment' }, now).pageCap).toBe(TIER_LIMITS.alignment.pagesPerScan);
    expect(resolveCrawlEntitlement({ tier: 'signal' }, now).pageCap).toBe(TIER_LIMITS.signal.pagesPerScan);
    expect(resolveCrawlEntitlement({ tier: 'agency' }, now).pageCap).toBe(TIER_LIMITS.agency.pagesPerScan);
    expect(resolveCrawlEntitlement({ tier: 'alignment' }, now).trial).toBe(false);
  });

  it('halves the page cap during an Alignment free trial', () => {
    const ent = resolveCrawlEntitlement({ tier: 'alignment', trial_ends_at: inDays(10) }, now);
    expect(ent.trial).toBe(true);
    expect(ent.allowed).toBe(true);
    expect(ent.pageCap).toBe(Math.floor(TIER_LIMITS.alignment.pagesPerScan * 0.5));
  });

  it('does not treat a long grant or an ended trial as a trial', () => {
    expect(resolveCrawlEntitlement({ tier: 'alignment', trial_ends_at: inDays(3650) }, now).trial).toBe(false);
    expect(resolveCrawlEntitlement({ tier: 'alignment', trial_ends_at: inDays(-1) }, now).trial).toBe(false);
  });

  it('lets more crawls run at once on higher tiers', () => {
    const a = resolveCrawlEntitlement({ tier: 'alignment' }, now).maxActiveCrawls;
    const s = resolveCrawlEntitlement({ tier: 'signal' }, now).maxActiveCrawls;
    const g = resolveCrawlEntitlement({ tier: 'agency' }, now).maxActiveCrawls;
    expect(a).toBeGreaterThanOrEqual(1);
    expect(s).toBeGreaterThan(a);
    expect(g).toBeGreaterThan(s);
  });
});

describe('trial crawl allowance', () => {
  it('is 2 per week and 4 in total', () => {
    expect(TRIAL_CRAWLS_PER_WEEK).toBe(2);
    expect(TRIAL_CRAWLS_TOTAL).toBe(4);
  });
  it('allows under both limits', () => {
    expect(decideCrawlTrialQuota(1, 3).allowed).toBe(true);
  });
  it('blocks at the weekly limit', () => {
    const d = decideCrawlTrialQuota(2, 2);
    expect(d.allowed).toBe(false);
    expect(d.code).toBe('TRIAL_WEEKLY_CRAWL_LIMIT');
  });
  it('blocks at the total limit even with weekly room', () => {
    const d = decideCrawlTrialQuota(0, 4);
    expect(d.allowed).toBe(false);
    expect(d.code).toBe('TRIAL_CRAWL_LIMIT');
  });
});

describe('request parsing', () => {
  it('clamps the page cap to the tier cap', () => {
    expect(clampPageCap(500, 35)).toBe(35);
    expect(clampPageCap('10', 35)).toBe(10);
    expect(clampPageCap(undefined, 35)).toBe(35);
    expect(clampPageCap(-4, 35)).toBe(35);
  });
  it('clamps depth to 1-4', () => {
    expect(clampDepth(9)).toBe(4);
    expect(clampDepth(0)).toBe(1);
    expect(clampDepth('2')).toBe(2);
    expect(clampDepth('x')).toBe(3);
  });
  it('maps discovery methods', () => {
    expect(parseDiscoveryMethod('sitemap')).toBe('sitemap');
    expect(parseDiscoveryMethod('links')).toBe('navigation');
    expect(parseDiscoveryMethod('nonsense')).toBe('hybrid');
  });
  it('accepts options as an object or JSON string, and never throws', () => {
    expect(parseUserCrawlOptions({ maxDepth: 2 })).toEqual({ maxDepth: 2 });
    expect(parseUserCrawlOptions('{"maxDepth":9,"discoveryMethod":"sitemap"}')).toEqual({ maxDepth: 4, discoveryMethod: 'sitemap' });
    expect(parseUserCrawlOptions('[object Object]')).toEqual({});
    expect(parseUserCrawlOptions({ excludePatterns: ['.*'], respectRobotsTxt: false })).toEqual({});
  });
});

describe('site scoping', () => {
  it('accepts the domain, www and subdomains', () => {
    expect(rootMatchesSite('https://example.com/', 'example.com')).toBe(true);
    expect(rootMatchesSite('https://www.example.com/pricing', 'example.com')).toBe(true);
    expect(rootMatchesSite('https://blog.example.com', 'example.com')).toBe(true);
  });
  it('rejects other domains, including look-alikes', () => {
    expect(rootMatchesSite('https://other.com', 'example.com')).toBe(false);
    expect(rootMatchesSite('https://notexample.com', 'example.com')).toBe(false);
    expect(rootMatchesSite('https://example.com.evil.io', 'example.com')).toBe(false);
    expect(rootMatchesSite('not a url', 'example.com')).toBe(false);
  });
  it('defaults the root to the site domain', () => {
    expect(resolveRootUrl('', 'example.com')).toBe('https://example.com/');
    expect(resolveRootUrl('example.com/docs#x', 'example.com')).toBe('https://example.com/docs');
    expect(resolveRootUrl('ftp://example.com', 'example.com')).toBeNull();
    expect(bareHost('https://WWW.Example.com')).toBe('example.com');
  });
});

describe('robots.txt rules', () => {
  const rules = (paths: string[]) => ({ disallowed: paths.map(robotsPathToRegExp), crawlDelay: 0 });
  it('honours Disallow: / (used to be skipped)', () => {
    expect(isAllowedByRobots('https://example.com/', rules(['/']))).toBe(false);
    expect(isAllowedByRobots('https://example.com/about', rules(['/']))).toBe(false);
  });
  it('handles prefixes, wildcards and $ anchors', () => {
    expect(isAllowedByRobots('https://example.com/admin/x', rules(['/admin']))).toBe(false);
    expect(isAllowedByRobots('https://example.com/blog', rules(['/admin']))).toBe(true);
    expect(isAllowedByRobots('https://example.com/a/b.pdf', rules(['/*.pdf$']))).toBe(false);
    expect(isAllowedByRobots('https://example.com/a/b.pdf?x', rules(['/*.pdf$']))).toBe(true);
  });
});
