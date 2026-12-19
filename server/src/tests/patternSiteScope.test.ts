import { beforeEach, describe, expect, it, vi } from 'vitest';

type Event = { url: string; lifecycle_event: string; score_delta: number; citation_delta: number };

const state = vi.hoisted(() => ({
  events: [] as Array<{ url: string; lifecycle_event: string; score_delta: number; citation_delta: number }>,
  inserts: [] as Array<{ params: unknown[]; sql: string }>,
  lookups: [] as Array<{ params: unknown[]; sql: string }>,
}));

// Mirrors the SQL host rule (aivis_site_host): lowercase host, no scheme, no "www.".
function hostOf(url: string): string {
  const m = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/([^/:?#]+)/.exec(url);
  return (m?.[1] ?? '').toLowerCase().replace(/^www\./, '');
}

vi.mock('../services/postgresql.js', () => ({
  isDatabaseAvailable: () => true,
  executeTransaction: vi.fn(),
  getPool: () => ({
    query: async (sql: string, params: unknown[] = []) => {
      if (sql.includes('SELECT DISTINCT')) {
        const hosts = [...new Set(state.events.map((e) => hostOf(e.url)))];
        return { rows: hosts.map((site_key) => ({ site_key })) };
      }
      if (sql.includes('COUNT(*) as total_events')) {
        const scope = String(params[3]);
        const rows = state.events.filter((e) => scope === '*' || hostOf(e.url) === scope);
        return {
          rows: [{
            total_events: rows.length,
            successes: rows.filter((e) => e.lifecycle_event === 'applied').length,
            regressions: rows.filter((e) => e.lifecycle_event === 'regressed').length,
            median_score_delta: null,
            median_citation_delta: null,
            best_patch_hash: null,
            best_patch_type: null,
          }],
        };
      }
      if (sql.includes('INSERT INTO fix_pattern_registry')) {
        state.inserts.push({ sql, params });
        return { rows: [] };
      }
      if (sql.includes('FROM fix_pattern_registry')) {
        state.lookups.push({ sql, params });
        return { rows: [] };
      }
      return { rows: [] };
    },
  }),
}));

import { lookupFixPattern, upsertFixPatternRegistry } from '../services/autoScoreFixService.js';
import { CROSS_SITE_KEY, PATTERN_SITE_SCOPE_STATEMENTS } from '../services/patternSiteSchema.js';

const SIG = 'missing_json_ld';

function ev(url: string, lifecycle_event: string): Event {
  return { url, lifecycle_event, score_delta: 5, citation_delta: 1 };
}

describe('per-site attribution for fix_pattern_registry', () => {
  beforeEach(() => {
    state.events = [];
    state.inserts = [];
    state.lookups = [];
  });

  it('writes a cross-site row and one row per site that shares the pattern', async () => {
    state.events = [
      ev('https://www.a.com/pricing', 'applied'),
      ev('https://a.com/about', 'applied'),
      ev('https://b.com/pricing', 'regressed'),
    ];
    await upsertFixPatternRegistry({ issueSignature: SIG, routeKey: '/pricing', viewportBucket: 'desktop', platform: 'github', tier: 'signal' });

    const byScope = new Map(state.inserts.map((i) => [String(i.params[5]), i.params]));
    expect([...byScope.keys()].sort()).toEqual([CROSS_SITE_KEY, 'a.com', 'b.com'].sort());

    // Cross-site row sees all three events, same as before this change.
    expect(byScope.get(CROSS_SITE_KEY)?.[6]).toBe(3);
    // Each site row only sees its own events: a.com has 2 applied, b.com has 1 regressed.
    expect(byScope.get('a.com')?.[6]).toBe(2);
    expect(byScope.get('a.com')?.[7]).toBe(2);
    expect(byScope.get('b.com')?.[6]).toBe(1);
    expect(byScope.get('b.com')?.[8]).toBe(1);
  });

  it('keys the upsert on site_key so sites never overwrite each other', async () => {
    state.events = [ev('https://a.com/x', 'applied'), ev('https://b.com/x', 'applied')];
    await upsertFixPatternRegistry({ issueSignature: SIG });
    for (const insert of state.inserts) {
      expect(insert.sql).toContain('site_key');
      expect(insert.sql).toContain('ON CONFLICT (issue_signature, route_key, viewport_bucket, platform, tier, site_key)');
    }
  });

  it('looks up the site row when a site is given, and the cross-site row otherwise', async () => {
    await lookupFixPattern({ issueSignature: SIG, routeKey: '/pricing', viewportBucket: 'desktop', platform: 'github', userTier: 'signal', siteKey: 'a.com' });
    await lookupFixPattern({ issueSignature: SIG, routeKey: '/pricing', viewportBucket: 'desktop', platform: 'github', userTier: 'signal' });
    expect(state.lookups[0].params[7]).toBe('a.com');
    expect(state.lookups[1].params[7]).toBe(CROSS_SITE_KEY);
    expect(state.lookups[0].sql).toContain('site_key = $8');
  });

  it('migration adds site_key with the cross-site default and keeps rollback coverage', () => {
    const all = PATTERN_SITE_SCOPE_STATEMENTS.join('\n');
    expect(all).toContain("ADD COLUMN IF NOT EXISTS site_key VARCHAR(253) NOT NULL DEFAULT '*'");
    expect(all).toContain('fix_pattern_registry_site_scope_uniq');
  });
});
