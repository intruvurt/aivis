import { describe, expect, it, vi } from 'vitest';

vi.mock('../services/postgresql.js', () => ({ getPool: () => ({ query: vi.fn(async () => ({ rows: [] })) }) }));
vi.mock('../services/notificationService.js', () => ({ createUserNotification: vi.fn(async () => undefined) }));

import {
  buildChangeEvents,
  claimsStateFrom,
  inQuietHours,
  normalizeAlertRules,
  passesRules,
  recordAndAlertCompetitorChanges,
  DEFAULT_ALERT_RULES,
} from '../services/competitorChangeEvents.js';
import type { ChangeSnapshot } from '../services/changeDetectionService.js';

const base: ChangeSnapshot = {
  pageTitle: 'acme analytics',
  metaDescription: 'old description',
  h1Count: 1,
  wordCount: 800,
  headingCount: 6,
  internalLinks: 20,
  externalLinks: 4,
  scriptCount: 5,
  schemaCount: 1,
  canonical: 'https://acme.com/',
  textDigest: 'a',
};

describe('buildChangeEvents', () => {
  it('records nothing on the first run (no baseline yet)', () => {
    expect(
      buildChangeEvents({ previous: null, next: base, changedSignals: ['initial_baseline'], previousClaims: null, nextClaims: null }),
    ).toEqual([]);
  });

  it('records nothing when the detector fell back (could not read the page)', () => {
    expect(
      buildChangeEvents({ previous: base, next: base, changedSignals: ['change_detector_fallback'], previousClaims: null, nextClaims: null }),
    ).toEqual([]);
  });

  it('turns a real title change into a messaging event with before and after', () => {
    const next = { ...base, pageTitle: 'acme ai visibility' };
    const [ev] = buildChangeEvents({ previous: base, next, changedSignals: ['title_changed'], previousClaims: null, nextClaims: null });
    expect(ev.signalType).toBe('messaging');
    expect(ev.materiality).toBe('medium');
    expect(ev.before).toContain('acme analytics');
    expect(ev.after).toContain('acme ai visibility');
  });

  it('turns changed price terms into a high pricing event listing what was added and removed', () => {
    const evs = buildChangeEvents({
      previous: base,
      next: base,
      changedSignals: ['claims_drifted'],
      previousClaims: { digest: 'd1', pricingTerms: ['$49/mo'], tierNames: ['pro'] },
      nextClaims: { digest: 'd2', pricingTerms: ['$59/mo'], tierNames: ['pro'] },
    });
    expect(evs).toHaveLength(1);
    expect(evs[0].signalType).toBe('pricing');
    expect(evs[0].materiality).toBe('high');
    expect(evs[0].summary).toContain('$59/mo');
    expect(evs[0].summary).toContain('$49/mo');
  });

  it('calls it a feature change when claims changed but prices and plans did not', () => {
    const evs = buildChangeEvents({
      previous: base,
      next: base,
      changedSignals: ['claims_drifted'],
      previousClaims: { digest: 'd1', pricingTerms: ['$49/mo'], tierNames: [] },
      nextClaims: { digest: 'd2', pricingTerms: ['$49/mo'], tierNames: [] },
    });
    expect(evs.map((e) => e.signalType)).toEqual(['feature']);
  });

  it('reports content shifts with the real word delta', () => {
    const next = { ...base, wordCount: 1100, textDigest: 'b' };
    const [ev] = buildChangeEvents({
      previous: base,
      next,
      changedSignals: ['content_changed', 'word_count_shift'],
      previousClaims: null,
      nextClaims: null,
    });
    expect(ev.signalType).toBe('content');
    expect(ev.materiality).toBe('medium');
    expect(ev.summary).toContain('+300 words');
  });
});

describe('alert rules', () => {
  it('filters by signal type and threshold', () => {
    const rules = normalizeAlertRules({ signal_types: ['pricing', 'messaging'], materiality_threshold: 'medium' });
    expect(passesRules({ signalType: 'pricing', materiality: 'high' }, rules)).toBe(true);
    expect(passesRules({ signalType: 'messaging', materiality: 'low' }, rules)).toBe(false);
    expect(passesRules({ signalType: 'content', materiality: 'high' }, rules)).toBe(false);
    const highOnly = { ...rules, materialityThreshold: 'high' as const };
    expect(passesRules({ signalType: 'messaging', materiality: 'medium' }, highOnly)).toBe(false);
  });

  it('handles quiet hours that wrap past midnight (UTC)', () => {
    const rules = { ...DEFAULT_ALERT_RULES, quietHoursStart: 22, quietHoursEnd: 7 };
    expect(inQuietHours(rules, new Date('2026-12-19T23:30:00Z'))).toBe(true);
    expect(inQuietHours(rules, new Date('2026-12-19T03:00:00Z'))).toBe(true);
    expect(inQuietHours(rules, new Date('2026-12-19T12:00:00Z'))).toBe(false);
    expect(inQuietHours({ ...DEFAULT_ALERT_RULES }, new Date())).toBe(false);
  });

  it('rejects bad stored hours instead of trusting them', () => {
    const r = normalizeAlertRules({ quiet_hours_start: 99, quiet_hours_end: '3', materiality_threshold: 'bogus' });
    expect(r.quietHoursStart).toBeNull();
    expect(r.quietHoursEnd).toBe(3);
    expect(r.materialityThreshold).toBe('medium');
  });

  it('reads claims saved by the monitor', () => {
    expect(claimsStateFrom({ pricing_digest: 'x', pricing_terms_found: ['$9'], tier_names_found: [] })).toEqual({
      digest: 'x',
      pricingTerms: ['$9'],
      tierNames: [],
    });
    expect(claimsStateFrom(null)).toBeNull();
  });
});

describe('recordAndAlertCompetitorChanges', () => {
  const events = buildChangeEvents({
    previous: base,
    next: { ...base, pageTitle: 'new title', metaDescription: 'new desc' },
    changedSignals: ['title_changed', 'meta_description_changed'],
    previousClaims: null,
    nextClaims: null,
  });

  function pool(rulesRow: any | null, failInsert = false) {
    const inserts: any[] = [];
    return {
      inserts,
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        if (sql.includes('INSERT INTO competitor_change_events')) {
          if (failInsert) throw new Error('db down');
          inserts.push(params);
          return { rows: [{ id: `ev${inserts.length}` }] };
        }
        if (sql.includes('FROM competitor_alert_rules')) return { rows: rulesRow ? [rulesRow] : [] };
        return { rows: [] };
      }),
    };
  }

  const args = { userId: 'u1', workspaceId: 'w1', competitorId: 'c1', competitorUrl: 'https://acme.com/', events };

  it('records every event in the feed, scoped to the user and workspace, and alerts on the user channels', async () => {
    const p = pool(null);
    const notify = vi.fn(async () => ({}));
    const out = await recordAndAlertCompetitorChanges(p, { ...args, now: new Date('2026-12-19T12:00:00Z') }, { notify });
    expect(out.recorded).toBe(1);
    expect(p.inserts[0].slice(0, 5)).toEqual(['c1', 'u1', 'w1', 'messaging', 'medium']);
    expect(notify).toHaveBeenCalledTimes(1);
    const ev = (notify.mock.calls[0] as any)[0];
    expect(ev.monitorType).toBe('competitor');
    expect(ev.onlyChannels).toBeUndefined();
    expect(ev.metadata.change_event_ids).toEqual(['ev1']);
  });

  it('records but does not alert when the change type is not in the rules', async () => {
    const p = pool({ signal_types: ['pricing'], materiality_threshold: 'medium' });
    const notify = vi.fn(async () => ({}));
    const out = await recordAndAlertCompetitorChanges(p, args, { notify });
    expect(out.recorded).toBe(1);
    expect(notify).not.toHaveBeenCalled();
  });

  it('keeps alerts in-app only during quiet hours', async () => {
    const p = pool({ signal_types: ['messaging'], materiality_threshold: 'all', quiet_hours_start: 22, quiet_hours_end: 7 });
    const notify = vi.fn(async () => ({}));
    const out = await recordAndAlertCompetitorChanges(p, { ...args, now: new Date('2026-12-19T23:00:00Z') }, { notify });
    expect(out.quiet).toBe(true);
    expect((notify.mock.calls[0] as any)[0].onlyChannels).toEqual(['in_app']);
  });

  it('never throws when the feed insert fails', async () => {
    const p = pool(null, true);
    const notify = vi.fn(async () => ({}));
    await expect(recordAndAlertCompetitorChanges(p, args, { notify })).resolves.toMatchObject({ recorded: 0 });
  });
});
