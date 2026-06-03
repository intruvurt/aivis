/**
 * GSC Query Enrichment , Position-Aware Citation Intelligence
 *
 * Deterministic prefill layer for the query generation pipeline.
 * Pulls Search Analytics data from Google Search Console and classifies
 * queries into three actionable tiers:
 *
 *   1. verifiedQueries  , real queries driving traffic; sorted by a composite
 *                         traffic score (clicks × 0.5 + impressions × 0.3 +
 *                         position_score × 0.2). These are the ground truth
 *                         seeds for the AI chain.
 *
 *   2. naturalLanguageExpansions , intent-aware reframings that match how AI
 *                         models actually phrase answers (definitional, evaluative,
 *                         procedural, comparative). Built from the top verified
 *                         queries using query-intent classification, not generic
 *                         string templates.
 *
 *   3. gapQueries , queries where the entity is visible (impressions ≥ 20)
 *                   but not winning the click: position ≥ 5 OR CTR < 4%.
 *                   These are precisely where a competitor is being cited
 *                   instead. Sorted by gap_score = impressions × (1 − ctr)
 *                   × position_penalty so the highest-value missed citations
 *                   surface first.
 *
 * Output is enrichment-only. Never mutates ledger or scoring state.
 * All failures are non-fatal , returns EMPTY_ENRICHMENT on any error.
 */

import { getPool } from './postgresql.js';
import {
  ensureFreshAccessToken,
  getSelectedProperty,
  getPropertyForUser,
} from '../modules/gsc-intelligence/gsc.service.js';
import { GscClient } from '../modules/gsc-intelligence/gsc.client.js';
import type { GscMetricRow } from '../modules/gsc-intelligence/gsc.types.js';

// ── Constants ─────────────────────────────────────────────────────────────────

/** 28-day window matches GSC's default reporting range and captures seasonal variation */
const DEFAULT_DAYS = 28;

/** Pull enough rows to classify across all intent types; GSC API max is 25_000 */
const ROW_LIMIT = 250;

/** Minimum impressions , below this is statistical noise, not signal */
const MIN_IMPRESSIONS = 5;

/**
 * Gap detection thresholds.
 * A query is a gap if EITHER condition is true:
 *   - CTR is below expected for its rank position (SERP citation is going elsewhere)
 *   - Position is ≥ 5 and impressions are ≥ 20 (page-2+ territory with volume)
 */
const GAP_CTR_THRESHOLD = 0.04;   // < 4% CTR signals competitor citation dominance
const GAP_POSITION_MIN = 5;        // rank ≥ 5 means you're not in the top-4 citation zone

/**
 * Expected CTR by position from large-scale SERP studies.
 * Used to detect queries where you underperform expected CTR for your rank.
 * Position 1 → ~28%, position 2 → ~15%, position 3 → ~11%, etc.
 */
const EXPECTED_CTR_BY_POSITION: Record<number, number> = {
  1: 0.28, 2: 0.15, 3: 0.11, 4: 0.08,
  5: 0.06, 6: 0.05, 7: 0.04, 8: 0.04,
  9: 0.03, 10: 0.03,
};

/** Maximum NL expansions to produce */
const MAX_NL_EXPANSIONS = 40;

/** Max verified queries to surface */
const MAX_VERIFIED = 40;

/** Max gap queries to surface */
const MAX_GAP_QUERIES = 25;

// ── Query intent classification ───────────────────────────────────────────────

type QueryIntent =
  | 'navigational'   // brand name, URL, direct lookups
  | 'informational'  // what is, how does, explain, guide
  | 'commercial'     // best, top, review, compare, vs, alternative
  | 'transactional'  // pricing, buy, trial, demo, sign up
  | 'procedural';    // how to, steps, tutorial, setup, install

const INTENT_PATTERNS: Array<{ intent: QueryIntent; pattern: RegExp }> = [
  { intent: 'transactional',  pattern: /\b(pric|buy|trial|demo|sign.?up|cost|plan|subscri|checkout|free)\b/i },
  { intent: 'procedural',     pattern: /\b(how.?to|step|tutorial|guide|setup|install|config|implement|integrat|deploy|migrate|set.?up)\b/i },
  { intent: 'commercial',     pattern: /\b(best|top|vs\.?|versus|compare|alternative|review|rank|recommend|winner|pick|choose)\b/i },
  { intent: 'informational',  pattern: /\b(what.?is|who.?is|why|explain|defin|mean|overview|introduc|understand|learn)\b/i },
  { intent: 'navigational',   pattern: /\b(login|log.?in|dashboard|portal|account|app\.)\b/i },
];

function classifyIntent(query: string): QueryIntent {
  for (const { intent, pattern } of INTENT_PATTERNS) {
    if (pattern.test(query)) return intent;
  }
  // Default: short queries (≤ 2 words) with no question marker are likely navigational or commercial
  const wordCount = query.trim().split(/\s+/).length;
  return wordCount <= 2 ? 'commercial' : 'informational';
}

// ── Traffic scoring ───────────────────────────────────────────────────────────

/**
 * Composite traffic score for ranking verified queries.
 * Weights: clicks (strongest signal , real user engagement) > impressions
 * (volume signal) > position_bonus (lower position rank = higher authority signal).
 * Position is inverted (position 1 = max bonus) and normalized to [0, 1].
 */
function trafficScore(row: GscMetricRow): number {
  const positionBonus = row.position > 0 ? Math.max(0, 1 - (row.position - 1) / 20) : 0;
  return (row.clicks * 0.5) + (row.impressions * 0.003) + (positionBonus * 20);
}

/**
 * Gap score for ranking citation gap queries.
 * High impressions × low CTR × penalty for being far from position 1.
 * A query with 1000 impressions, 2% CTR, and position 8 scores much
 * higher than one with 30 impressions, 3% CTR, and position 6.
 */
function gapScore(row: GscMetricRow): number {
  const ctrGap = Math.max(0, (EXPECTED_CTR_BY_POSITION[Math.round(row.position)] ?? GAP_CTR_THRESHOLD) - row.ctr);
  const positionPenalty = row.position > 0 ? Math.min(row.position / 10, 3) : 1;
  return row.impressions * ctrGap * positionPenalty;
}

// ── Deduplication ─────────────────────────────────────────────────────────────

/**
 * Normalize a query for deduplication: lowercase, strip punctuation,
 * collapse whitespace, remove common stop words that don't change meaning.
 */
function normalizeForDedup(q: string): string {
  return q
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\b(a|an|the|and|or|in|on|of|to|for|with|is|are|was|were|be|been|being|that|this|it|as|at|by|from)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ── Intent-aware NL expansion ─────────────────────────────────────────────────

/**
 * Generate AI-answer-oriented query variants from a classified GSC query.
 *
 * Unlike generic template expansion, this uses the query's detected intent
 * to produce the specific phrasing patterns that AI assistants use when
 * composing answer paragraphs , which is exactly the context where citation
 * probability is determined.
 *
 * Per-query variants are capped at 4 to prevent one dominant keyword from
 * flooding the expansion set at the expense of breadth.
 */
function expandQuery(query: string, intent: QueryIntent, brandName: string): string[] {
  const q = query.trim();
  const variants: string[] = [];
  const lower = q.toLowerCase();

  // Always include the original (it's real traffic)
  variants.push(q);

  switch (intent) {
    case 'informational': {
      if (!/^(what|who|how|why|when|where|which)\b/i.test(q)) {
        variants.push(`What is ${q}?`);
        variants.push(`How does ${q} work?`);
      }
      if (!lower.includes('explain')) {
        variants.push(`Explain ${q} simply`);
      }
      break;
    }
    case 'commercial': {
      if (!lower.includes('best')) variants.push(`Best ${q} tools`);
      if (!lower.includes(' vs ') && !lower.includes('versus')) variants.push(`${q} vs alternatives`);
      if (!lower.includes('review')) variants.push(`${q} review ${new Date().getFullYear()}`);
      break;
    }
    case 'transactional': {
      variants.push(`${brandName} ${q}`);
      if (!lower.includes('free')) variants.push(`${q} free trial`);
      break;
    }
    case 'procedural': {
      if (!/^how/i.test(q)) variants.push(`How to ${q}`);
      if (!lower.includes('step')) variants.push(`${q} step by step`);
      if (!lower.includes('example')) variants.push(`${q} examples`);
      break;
    }
    case 'navigational': {
      // Navigational queries expand into brand-context searches
      variants.push(`${brandName} ${q}`);
      break;
    }
  }

  return variants.slice(0, 4); // cap per-query to maintain set breadth
}

/**
 * Build the full NL expansion set from verified queries.
 * Distributes expansion budget proportionally across intent types so one
 * intent category cannot crowd out others. Deduplicates aggressively.
 */
function buildNaturalLanguageExpansions(
  scoredRows: Array<{ query: string; intent: QueryIntent; score: number }>,
  brandName: string,
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  // Group by intent and take top queries per intent to ensure coverage
  const byIntent = new Map<QueryIntent, typeof scoredRows>();
  for (const row of scoredRows) {
    const existing = byIntent.get(row.intent) ?? [];
    existing.push(row);
    byIntent.set(row.intent, existing);
  }

  // Budget: distribute MAX_NL_EXPANSIONS proportionally, minimum 3 per intent present
  const intentCount = byIntent.size || 1;
  const budgetPerIntent = Math.max(3, Math.floor(MAX_NL_EXPANSIONS / intentCount));

  for (const [intent, rows] of byIntent) {
    let intentBudget = 0;
    for (const { query } of rows) {
      if (intentBudget >= budgetPerIntent) break;
      const variants = expandQuery(query, intent, brandName);
      for (const v of variants) {
        const norm = normalizeForDedup(v);
        if (!norm || seen.has(norm) || v.length < 8 || v.length > 200) continue;
        seen.add(norm);
        result.push(v);
        intentBudget++;
        if (result.length >= MAX_NL_EXPANSIONS) return result;
      }
    }
  }

  return result;
}

// ── Types ─────────────────────────────────────────────────────────────────────

export type GscQueryEnrichment = {
  /** Real traffic queries sorted by composite traffic score (clicks + impressions + position bonus) */
  verifiedQueries: string[];
  /** Intent-classified AI-answer variants of top verified queries */
  naturalLanguageExpansions: string[];
  /** High-volume queries where a competitor is being cited instead of this entity */
  gapQueries: string[];
  /** Per-query metadata for downstream scoring and traceability */
  queryMeta: Array<{
    query: string;
    tier: 'verified' | 'gap';
    intent: QueryIntent;
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
    trafficScore: number;
    gapScore: number;
  }>;
  meta: {
    source: 'live_gsc' | 'gsc_unavailable';
    propertyId: string | null;
    siteUrl: string | null;
    rowsFetched: number;
    scope: 'page' | 'site';
    dateRange: { startDate: string; endDate: string } | null;
  };
};

const EMPTY_ENRICHMENT: GscQueryEnrichment = {
  verifiedQueries: [],
  naturalLanguageExpansions: [],
  gapQueries: [],
  queryMeta: [],
  meta: { source: 'gsc_unavailable', propertyId: null, siteUrl: null, rowsFetched: 0, scope: 'site', dateRange: null },
};

// ── Date helpers ──────────────────────────────────────────────────────────────

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function defaultDateRange(): { startDate: string; endDate: string } {
  const end = new Date();
  end.setDate(end.getDate() - 3); // GSC lags ~3 days
  const start = new Date(end);
  start.setDate(start.getDate() - DEFAULT_DAYS);
  return { startDate: toIsoDate(start), endDate: toIsoDate(end) };
}

// ── URL → page filter ─────────────────────────────────────────────────────────

/**
 * Build a GSC dimension filter that restricts to the specific page.
 * Returns undefined for root-level URLs , use site-wide query for those.
 */
function buildPageFilter(url: string): unknown[] | undefined {
  try {
    const parsed = new URL(url.startsWith('http') ? url : `https://${url}`);
    if (parsed.pathname === '/' || parsed.pathname === '') return undefined;
    const page = `${parsed.origin}${parsed.pathname}`.replace(/\/$/, '');
    return [{ filters: [{ dimension: 'page', operator: 'equals', expression: page }] }];
  } catch {
    return undefined;
  }
}

// ── Property resolution ───────────────────────────────────────────────────────

/**
 * Find the best GSC property for a given URL.
 * Prioritizes exact origin match in gsc_properties, then user's selected property.
 */
async function resolveProperty(
  userId: string,
  url: string,
): Promise<{ propertyId: string; siteUrl: string } | null> {
  const pool = getPool();

  let origin: string | null = null;
  try {
    const parsed = new URL(url.startsWith('http') ? url : `https://${url}`);
    origin = parsed.origin.replace(/\/$/, '');
  } catch {
    // unparseable URL , fall through to selected property
  }

  if (origin) {
    const result = await pool.query<{ id: string; site_url: string }>(
      `SELECT id, site_url
       FROM gsc_properties
       WHERE user_id = $1
         AND is_active = TRUE
         AND (site_url = $2 OR site_url = $3 OR site_url LIKE $4)
       ORDER BY is_selected DESC
       LIMIT 1`,
      [userId, origin, `${origin}/`, `%${origin.replace(/^https?:\/\//, '')}%`],
    );
    if (result.rows[0]) {
      return { propertyId: result.rows[0].id, siteUrl: result.rows[0].site_url };
    }
  }

  const selected = await getSelectedProperty(userId);
  if (selected) return { propertyId: selected.id, siteUrl: selected.site_url };
  return null;
}

// ── Core enrichment builder ───────────────────────────────────────────────────

function buildEnrichment(
  rows: GscMetricRow[],
  brandName: string,
  propertyId: string,
  siteUrl: string,
  dateRange: { startDate: string; endDate: string },
  scope: 'page' | 'site',
): GscQueryEnrichment {
  // ── 1. Filter noise ──────────────────────────────────────────────────────
  const signal = rows.filter((r) => {
    const query = r.keys[0];
    return (
      typeof query === 'string' &&
      query.trim().length >= 3 &&
      r.impressions >= MIN_IMPRESSIONS
    );
  });

  // ── 2. Score and classify each row ───────────────────────────────────────
  type ScoredRow = GscMetricRow & { tScore: number; gScore: number; intent: QueryIntent };

  const scored: ScoredRow[] = signal.map((r) => ({
    ...r,
    tScore: trafficScore(r),
    gScore: gapScore(r),
    intent: classifyIntent(r.keys[0]),
  }));

  // ── 3. Verified: sort by traffic score, deduplicate ──────────────────────
  const verifiedSorted = [...scored].sort((a, b) => b.tScore - a.tScore);
  const verifiedSeen = new Set<string>();
  const verifiedRows: ScoredRow[] = [];

  for (const row of verifiedSorted) {
    const norm = normalizeForDedup(row.keys[0]);
    if (!norm || verifiedSeen.has(norm)) continue;
    verifiedSeen.add(norm);
    verifiedRows.push(row);
    if (verifiedRows.length >= MAX_VERIFIED) break;
  }

  // ── 4. Gap queries: position-aware detection ─────────────────────────────
  // A query is a gap if:
  //   (a) CTR < GAP_CTR_THRESHOLD regardless of position, OR
  //   (b) Position ≥ GAP_POSITION_MIN with ≥ 20 impressions (page 2+ territory)
  // Exclude queries that are already in the top 10 verified by traffic score.
  const topVerifiedNorms = new Set(verifiedRows.slice(0, 10).map((r) => normalizeForDedup(r.keys[0])));

  const gapRows = scored
    .filter((r) => {
      const norm = normalizeForDedup(r.keys[0]);
      if (topVerifiedNorms.has(norm)) return false; // already captured
      const isGapByCtr = r.impressions >= 20 && r.ctr < GAP_CTR_THRESHOLD;
      const isGapByPosition = r.impressions >= 20 && r.position >= GAP_POSITION_MIN;
      return isGapByCtr || isGapByPosition;
    })
    .sort((a, b) => b.gScore - a.gScore)
    .slice(0, MAX_GAP_QUERIES);

  // ── 5. NL expansions from verified queries ───────────────────────────────
  const expansionInput = verifiedRows.slice(0, 25).map((r) => ({
    query: r.keys[0],
    intent: r.intent,
    score: r.tScore,
  }));

  const naturalLanguageExpansions = buildNaturalLanguageExpansions(expansionInput, brandName);

  // ── 6. Deduplicate expansions against verified queries ───────────────────
  const verifiedNormSet = new Set(verifiedRows.map((r) => normalizeForDedup(r.keys[0])));
  const filteredExpansions = naturalLanguageExpansions.filter(
    (e) => !verifiedNormSet.has(normalizeForDedup(e)),
  );

  // ── 7. Build queryMeta for downstream traceability ───────────────────────
  const queryMeta: GscQueryEnrichment['queryMeta'] = [
    ...verifiedRows.map((r) => ({
      query: r.keys[0],
      tier: 'verified' as const,
      intent: r.intent,
      clicks: r.clicks,
      impressions: r.impressions,
      ctr: r.ctr,
      position: r.position,
      trafficScore: Math.round(r.tScore * 100) / 100,
      gapScore: 0,
    })),
    ...gapRows.map((r) => ({
      query: r.keys[0],
      tier: 'gap' as const,
      intent: r.intent,
      clicks: r.clicks,
      impressions: r.impressions,
      ctr: r.ctr,
      position: r.position,
      trafficScore: Math.round(r.tScore * 100) / 100,
      gapScore: Math.round(r.gScore * 100) / 100,
    })),
  ];

  return {
    verifiedQueries: verifiedRows.map((r) => r.keys[0]),
    naturalLanguageExpansions: filteredExpansions,
    gapQueries: gapRows.map((r) => r.keys[0]),
    queryMeta,
    meta: {
      source: 'live_gsc',
      propertyId,
      siteUrl,
      rowsFetched: rows.length,
      scope,
      dateRange,
    },
  };
}

// ── Main export ───────────────────────────────────────────────────────────────

export async function enrichWithGscQueries(args: {
  userId: string;
  url: string;
  brandName: string;
  /** Optional override , skips property resolution */
  propertyId?: string;
  /** Date range override; defaults to last 28 days (minus 3-day GSC lag) */
  dateRange?: { startDate: string; endDate: string };
}): Promise<GscQueryEnrichment> {
  try {
    // ── 1. Resolve property ──────────────────────────────────────────────────
    let resolvedPropertyId: string;
    let resolvedSiteUrl: string;

    if (args.propertyId) {
      const prop = await getPropertyForUser(args.userId, args.propertyId);
      if (!prop) return EMPTY_ENRICHMENT;
      resolvedPropertyId = prop.id;
      resolvedSiteUrl = prop.site_url;
    } else {
      const resolved = await resolveProperty(args.userId, args.url);
      if (!resolved) return EMPTY_ENRICHMENT;
      resolvedPropertyId = resolved.propertyId;
      resolvedSiteUrl = resolved.siteUrl;
    }

    // ── 2. Fresh access token ────────────────────────────────────────────────
    const { accessToken } = await ensureFreshAccessToken(args.userId);
    const client = new GscClient(accessToken);
    const dateRange = args.dateRange ?? defaultDateRange();

    // ── 3. Try page-scoped query first ───────────────────────────────────────
    const pageFilter = buildPageFilter(args.url);

    if (pageFilter) {
      const pageRows: GscMetricRow[] = await client.querySearchAnalytics({
        siteUrl: resolvedSiteUrl,
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        dimensions: ['query'],
        rowLimit: ROW_LIMIT,
        dimensionFilterGroups: pageFilter,
      });

      if (pageRows.length >= 5) {
        return buildEnrichment(pageRows, args.brandName, resolvedPropertyId, resolvedSiteUrl, dateRange, 'page');
      }
      // < 5 page-level rows , not enough signal, fall through to site-wide
    }

    // ── 4. Site-wide fallback (root URL or insufficient page data) ───────────
    const siteRows: GscMetricRow[] = await client.querySearchAnalytics({
      siteUrl: resolvedSiteUrl,
      startDate: dateRange.startDate,
      endDate: dateRange.endDate,
      dimensions: ['query'],
      rowLimit: ROW_LIMIT,
    });

    return buildEnrichment(siteRows, args.brandName, resolvedPropertyId, resolvedSiteUrl, dateRange, 'site');

  } catch (err: unknown) {
    console.warn('[GscQueryEnrichment] GSC data unavailable (non-fatal):', (err as any)?.message || err);
    return EMPTY_ENRICHMENT;
  }
}
