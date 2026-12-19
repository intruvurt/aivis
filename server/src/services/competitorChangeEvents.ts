/**
 * Competitor change feed + alert rules.
 *
 * Each competitor monitor run compares the new crawl with the last one
 * (changeDetectionService). This module turns those real differences into
 * rows in competitor_change_events (the Change feed on /app/competitors) and
 * decides which of them alert, using the user's competitor_alert_rules
 * (signal types, threshold, quiet hours). Alerts are delivered on the
 * channels the user picks for competitor monitors on the Monitors page.
 *
 * Only changes the crawler can actually see are recorded: pricing and plan
 * terms, feature claims, title/description (messaging), and page content or
 * structure. Hiring, social and company events are not detected, so none are
 * ever recorded for them.
 */
import type { ChangeSnapshot } from './changeDetectionService.js';
import { notifyMonitorEvent, type MonitorChannel } from './monitorSettings.js';

export type Materiality = 'high' | 'medium' | 'low';
export const DETECTABLE_SIGNAL_TYPES = ['pricing', 'feature', 'messaging', 'content'] as const;
export type DetectableSignalType = (typeof DETECTABLE_SIGNAL_TYPES)[number];

export type ClaimsState = {
  digest: string | null;
  pricingTerms: string[];
  tierNames: string[];
};

export type DraftChangeEvent = {
  signalType: DetectableSignalType;
  materiality: Materiality;
  summary: string;
  before: string | null;
  after: string | null;
  confidence: number;
  evidence: Record<string, unknown>;
};

export type AlertRules = {
  signalTypes: string[];
  materialityThreshold: 'high' | 'medium' | 'all';
  quietHoursStart: number | null;
  quietHoursEnd: number | null;
};

export const DEFAULT_ALERT_RULES: AlertRules = {
  signalTypes: ['pricing', 'feature', 'messaging'],
  materialityThreshold: 'medium',
  quietHoursStart: null,
  quietHoursEnd: null,
};

const TECHNICAL_SIGNALS = ['schema_changed', 'canonical_changed', 'link_graph_changed', 'script_bundle_changed'];

function list(values: string[], max = 8): string {
  const v = values.slice(0, max);
  return v.length ? v.join(', ') : '(none)';
}

function quote(s: string): string {
  return s ? `"${s.length > 160 ? `${s.slice(0, 157)}...` : s}"` : '(empty)';
}

/**
 * Pure: turn one run's detected differences into feed events.
 * Returns [] for the first run (no baseline yet) and for detector fallbacks.
 */
export function buildChangeEvents(input: {
  previous: ChangeSnapshot | null;
  next: ChangeSnapshot | null;
  changedSignals: string[];
  previousClaims: ClaimsState | null;
  nextClaims: ClaimsState | null;
}): DraftChangeEvent[] {
  const { previous, next, changedSignals } = input;
  if (!previous || !next) return [];
  if (changedSignals.includes('initial_baseline') || changedSignals.includes('change_detector_fallback')) return [];
  const has = (s: string) => changedSignals.includes(s);
  const events: DraftChangeEvent[] = [];

  // Pricing / plan terms and feature claims (from the claims digest).
  const pc = input.previousClaims;
  const nc = input.nextClaims;
  if (pc?.digest && nc?.digest && pc.digest !== nc.digest) {
    const prevPricing = [...new Set(pc.pricingTerms)].sort();
    const nextPricing = [...new Set(nc.pricingTerms)].sort();
    const prevTiers = [...new Set(pc.tierNames)].sort();
    const nextTiers = [...new Set(nc.tierNames)].sort();
    const pricingChanged = prevPricing.join('|') !== nextPricing.join('|');
    const tiersChanged = prevTiers.join('|') !== nextTiers.join('|');
    if (pricingChanged || tiersChanged) {
      const added = nextPricing.filter((t) => !prevPricing.includes(t));
      const removed = prevPricing.filter((t) => !nextPricing.includes(t));
      const parts: string[] = [];
      if (added.length) parts.push(`new price terms: ${list(added, 5)}`);
      if (removed.length) parts.push(`removed: ${list(removed, 5)}`);
      if (tiersChanged) parts.push(`plan names now: ${list(nextTiers, 6)}`);
      events.push({
        signalType: 'pricing',
        materiality: 'high',
        summary: `Pricing or plans changed (${parts.join('; ')}).`,
        before: `Price terms: ${list(prevPricing)}\nPlan names: ${list(prevTiers)}`,
        after: `Price terms: ${list(nextPricing)}\nPlan names: ${list(nextTiers)}`,
        confidence: 0.9,
        evidence: { added_price_terms: added, removed_price_terms: removed, tier_names_before: prevTiers, tier_names_after: nextTiers },
      });
    } else {
      events.push({
        signalType: 'feature',
        materiality: 'medium',
        summary: 'Feature or product claims on the page changed. Prices and plan names stayed the same.',
        before: null,
        after: null,
        confidence: 0.7,
        evidence: { claims_digest_before: pc.digest, claims_digest_after: nc.digest },
      });
    }
  }

  // Messaging: title and meta description.
  if (has('title_changed') || has('meta_description_changed')) {
    const titleChanged = has('title_changed');
    const before: string[] = [];
    const after: string[] = [];
    if (titleChanged) {
      before.push(`Title: ${quote(previous.pageTitle)}`);
      after.push(`Title: ${quote(next.pageTitle)}`);
    }
    if (has('meta_description_changed')) {
      before.push(`Description: ${quote(previous.metaDescription)}`);
      after.push(`Description: ${quote(next.metaDescription)}`);
    }
    events.push({
      signalType: 'messaging',
      materiality: titleChanged ? 'medium' : 'low',
      summary: titleChanged
        ? `Page title changed to ${quote(next.pageTitle)}.`
        : 'Meta description changed.',
      before: before.join('\n'),
      after: after.join('\n'),
      confidence: 0.95,
      evidence: { changed_signals: changedSignals.filter((s) => s === 'title_changed' || s === 'meta_description_changed') },
    });
  }

  // Content and structure.
  const contentSignals = changedSignals.filter((s) =>
    ['content_changed', 'word_count_shift', 'heading_structure_changed', ...TECHNICAL_SIGNALS].includes(s),
  );
  if (contentSignals.length) {
    const big = has('word_count_shift') || has('heading_structure_changed');
    const delta = next.wordCount - previous.wordCount;
    const bits: string[] = [];
    if (has('word_count_shift')) bits.push(`${delta > 0 ? '+' : ''}${delta} words`);
    if (has('heading_structure_changed')) bits.push(`H1 count ${previous.h1Count} to ${next.h1Count}`);
    if (has('content_changed') && !bits.length) bits.push('text edited');
    if (has('schema_changed')) bits.push(`structured data blocks ${previous.schemaCount} to ${next.schemaCount}`);
    if (has('canonical_changed')) bits.push('canonical URL changed');
    if (has('link_graph_changed')) bits.push('links changed');
    if (has('script_bundle_changed')) bits.push('scripts changed');
    const snap = (s: ChangeSnapshot) =>
      `Words: ${s.wordCount}\nHeadings: ${s.headingCount} (H1: ${s.h1Count})\nStructured data blocks: ${s.schemaCount}\nLinks: ${s.internalLinks} internal, ${s.externalLinks} external\nCanonical: ${s.canonical || '(none)'}`;
    events.push({
      signalType: 'content',
      materiality: big ? 'medium' : 'low',
      summary: `Page content changed (${bits.join(', ')}).`,
      before: snap(previous),
      after: snap(next),
      confidence: 0.85,
      evidence: { changed_signals: contentSignals, word_delta: delta },
    });
  }

  return events;
}

const RANK: Record<Materiality, number> = { high: 3, medium: 2, low: 1 };

export function passesRules(ev: { signalType: string; materiality: Materiality }, rules: AlertRules): boolean {
  if (!rules.signalTypes.includes(ev.signalType)) return false;
  if (rules.materialityThreshold === 'high') return ev.materiality === 'high';
  if (rules.materialityThreshold === 'medium') return RANK[ev.materiality] >= RANK.medium;
  return true;
}

/** Quiet hours are whole UTC hours; start > end wraps past midnight (22 to 7). */
export function inQuietHours(rules: AlertRules, now: Date = new Date()): boolean {
  const s = rules.quietHoursStart;
  const e = rules.quietHoursEnd;
  if (s == null || e == null || s === e) return false;
  const h = now.getUTCHours();
  return s < e ? h >= s && h < e : h >= s || h < e;
}

export function normalizeAlertRules(row: any | null | undefined): AlertRules {
  if (!row) return { ...DEFAULT_ALERT_RULES };
  const hour = (v: unknown) => {
    const n = Number(v);
    return v == null || v === '' || !Number.isInteger(n) || n < 0 || n > 23 ? null : n;
  };
  const mat = ['high', 'medium', 'all'].includes(String(row.materiality_threshold))
    ? (String(row.materiality_threshold) as AlertRules['materialityThreshold'])
    : 'medium';
  return {
    signalTypes: Array.isArray(row.signal_types) ? row.signal_types.map(String) : [...DEFAULT_ALERT_RULES.signalTypes],
    materialityThreshold: mat,
    quietHoursStart: hour(row.quiet_hours_start),
    quietHoursEnd: hour(row.quiet_hours_end),
  };
}

export function claimsStateFrom(source: any): ClaimsState | null {
  if (!source || typeof source !== 'object') return null;
  const digest = source.pricing_digest ?? source.claims_digest ?? null;
  if (!digest) return null;
  return {
    digest: String(digest),
    pricingTerms: Array.isArray(source.pricing_terms_found ?? source.pricing_terms)
      ? (source.pricing_terms_found ?? source.pricing_terms).map(String)
      : [],
    tierNames: Array.isArray(source.tier_names_found ?? source.tier_names)
      ? (source.tier_names_found ?? source.tier_names).map(String)
      : [],
  };
}

const FRONTEND_URL = (process.env.FRONTEND_URL || process.env.VITE_FRONTEND_URL || 'https://aivis.biz')
  .split(',')[0]
  .trim()
  .replace(/\/$/, '');

type Queryable = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> };

/**
 * Record a run's events in the feed and send one alert for the ones that pass
 * the user's rules. During quiet hours the alert is in-app only.
 * Never throws: a feed failure must not stop the monitor loop.
 */
export async function recordAndAlertCompetitorChanges(
  pool: Queryable,
  args: {
    userId: string;
    workspaceId: string | null;
    competitorId: string;
    competitorUrl: string;
    competitorName?: string | null;
    events: DraftChangeEvent[];
    extraMessage?: string;
    metadata?: Record<string, unknown>;
    now?: Date;
  },
  deps: { notify?: typeof notifyMonitorEvent } = {},
): Promise<{ recorded: number; alerted: number; quiet: boolean }> {
  const result = { recorded: 0, alerted: 0, quiet: false };
  if (!args.events.length) return result;
  const ids: string[] = [];
  for (const ev of args.events) {
    try {
      const { rows } = await pool.query(
        `INSERT INTO competitor_change_events
           (competitor_id, user_id, workspace_id, signal_type, materiality, summary,
            source_url, before_snapshot, after_snapshot, confidence, evidence)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         RETURNING id`,
        [
          args.competitorId,
          args.userId,
          args.workspaceId,
          ev.signalType,
          ev.materiality,
          ev.summary,
          args.competitorUrl,
          ev.before,
          ev.after,
          ev.confidence,
          JSON.stringify({ ...ev.evidence, source: 'competitor_monitor' }),
        ],
      );
      if (rows[0]?.id) ids.push(String(rows[0].id));
      result.recorded++;
    } catch (err: any) {
      console.warn(`[competitor-feed] insert failed for ${args.competitorUrl}: ${err?.message || err}`);
    }
  }

  let rules = { ...DEFAULT_ALERT_RULES };
  try {
    const { rows } = await pool.query(`SELECT * FROM competitor_alert_rules WHERE user_id = $1 LIMIT 1`, [args.userId]);
    rules = normalizeAlertRules(rows[0]);
  } catch {
    /* defaults */
  }
  const alertable = args.events.filter((e) => passesRules(e, rules));
  if (!alertable.length) return result;

  result.quiet = inQuietHours(rules, args.now);
  const name = args.competitorName || args.competitorUrl;
  const message = [
    ...alertable.map((e) => `- ${e.summary}`),
    args.extraMessage || '',
    'See the Change feed on the Competitors page for before and after.',
  ]
    .filter(Boolean)
    .join('\n');
  const onlyChannels: MonitorChannel[] | undefined = result.quiet ? ['in_app'] : undefined;
  try {
    await (deps.notify || notifyMonitorEvent)({
      userId: args.userId,
      monitorType: 'competitor',
      eventType: 'competitor_monitoring_change',
      title: `${name}: ${alertable.length === 1 ? `${alertable[0].signalType} change` : `${alertable.length} changes`} detected`,
      message,
      url: args.competitorUrl,
      link: `${FRONTEND_URL}/app/competitors`,
      // These passed the user's own alert rules, so they go to email too.
      important: true,
      onlyChannels,
      metadata: {
        ...(args.metadata || {}),
        competitor_id: args.competitorId,
        change_event_ids: ids,
        signal_types: alertable.map((e) => e.signalType),
        quiet_hours: result.quiet,
      },
    });
    result.alerted = alertable.length;
  } catch (err: any) {
    console.warn(`[competitor-feed] alert failed for ${args.competitorUrl}: ${err?.message || err}`);
  }
  return result;
}
