/**
 * llmTrackerBuilder.ts
 *
 * Builds a LlmTrackerSurface (the Live LLM Tracker table) strictly from
 * citation_results + visibility_events. One row per prompt x engine.
 *
 * Data sources:
 *   citation_tests    -> latest two completed tests for user+url (movement)
 *   citation_results  -> { query, platform, mentioned, position, excerpt,
 *                          competitors_mentioned, created_at }
 *   visibility_events -> { prompt, model_used, cited_sources[] }  (sources enrich)
 *
 * No heuristic scoring of the entity itself — every field is derived from stored
 * measurement rows. Sentiment is a deterministic lexicon read of the excerpt.
 */

import { getPool } from './postgresql.js';
import { emitBackboneEvent } from './eventBackbone.js';
import type {
  CitationEngine,
  LlmTrackerRow,
  LlmTrackerSurface,
  TrackerSentiment,
} from '@aivis/shared-types';

const ENGINES: CitationEngine[] = ['chatgpt', 'perplexity', 'claude', 'google_ai'];

// Unit-separator control char — guaranteed never to appear in a prompt string.
const KEY_SEP = '␟';

interface RawRow {
  query: string;
  platform: string;
  mentioned: boolean;
  position: number | null;
  excerpt: string | null;
  competitors_mentioned: unknown;
  created_at: string;
  test_id: string;
}

// --- Deterministic sentiment (excerpt lexicon) --------------------------------

const POSITIVE = [
  'best', 'leading', 'top', 'trusted', 'recommended', 'excellent', 'popular',
  'reliable', 'strong', 'preferred', 'authoritative', 'reputable', 'award',
  'innovative', 'high-quality', 'well-regarded', 'go-to', 'emerging', 'unique', 'standout',
];
const NEGATIVE = [
  'worst', 'poor', 'unreliable', 'avoid', 'lacking', 'limited', 'outdated',
  'weak', 'concern', 'criticized', 'controversial', 'declined', 'problem',
  'complaint', 'disappointing', 'inferior', 'questionable', 
  
];

function deriveSentiment(cited: boolean, excerpt: string | null): TrackerSentiment {
  if (!cited) return 'absent';
  if (!excerpt) return 'neutral';
  const t = excerpt.toLowerCase();
  let score = 0;
  for (const w of POSITIVE) if (t.includes(w)) score += 1;
  for (const w of NEGATIVE) if (t.includes(w)) score -= 1;
  if (score > 0) return 'positive';
  if (score < 0) return 'negative';
  return 'neutral';
}

// --- Brand / source normalization ---------------------------------------------

function asStringList(v: unknown): string[] {
  if (Array.isArray(v)) {
    return v
      .map((x) =>
        typeof x === 'string'
          ? x
          : typeof x === 'object' && x
            ? String((x as any).name ?? (x as any).brand ?? '')
            : '',
      )
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (typeof v === 'string') {
    try {
      const parsed = JSON.parse(v);
      if (Array.isArray(parsed)) return asStringList(parsed);
    } catch {
      return v.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  return [];
}

/** Most-frequent-first unique list, capped. */
function rankByFrequency(items: string[], cap: number): string[] {
  const counts = new Map<string, number>();
  for (const raw of items) {
    const key = raw.trim();
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, cap)
    .map(([k]) => k);
}

// --- Per-pair aggregation ------------------------------------------------------

interface PairAgg {
  prompt: string;
  engine: CitationEngine;
  cited: boolean;
  count: number;
  bestRank: number | null;
  excerpt: string | null;
  lastSeenAt: string;
  brands: string[];
}

function pairKey(query: string, engine: string): string {
  return `${query}${KEY_SEP}${engine}`;
}

function buildPairMap(rows: RawRow[]): Map<string, PairAgg> {
  const map = new Map<string, PairAgg>();
  for (const row of rows) {
    const engine = row.platform as CitationEngine;
    if (!ENGINES.includes(engine)) continue;
    const key = pairKey(row.query, engine);
    let agg = map.get(key);
    if (!agg) {
      agg = {
        prompt: row.query,
        engine,
        cited: false,
        count: 0,
        bestRank: null,
        excerpt: null,
        lastSeenAt: row.created_at,
        brands: [],
      };
      map.set(key, agg);
    }
    if (row.mentioned) {
      agg.cited = true;
      agg.count += 1;
      if (typeof row.position === 'number' && row.position > 0) {
        agg.bestRank = agg.bestRank === null ? row.position : Math.min(agg.bestRank, row.position);
      }
      if (!agg.excerpt && row.excerpt) agg.excerpt = row.excerpt;
    }
    if (row.created_at > agg.lastSeenAt) agg.lastSeenAt = row.created_at;
    agg.brands.push(...asStringList(row.competitors_mentioned));
  }
  return map;
}

// --- Public API ----------------------------------------------------------------

export async function buildLlmTrackerSurface(
  userId: string,
  url: string,
): Promise<LlmTrackerSurface> {
  const pool = getPool();
  try {
    const { rows: tests } = await pool.query<{ id: string }>(
      `SELECT id FROM citation_tests
        WHERE user_id = $1 AND url = $2 AND status = 'completed'
        ORDER BY created_at DESC LIMIT 2`,
      [userId, url],
    );
    if (tests.length === 0) return emptyTracker(url);

    const currentTestId = tests[0].id;
    const previousTestId = tests.length > 1 ? tests[1].id : null;
    const testIds = previousTestId ? [currentTestId, previousTestId] : [currentTestId];

    const { rows: rawRows } = await pool.query<RawRow>(
      `SELECT cr.query, cr.platform, cr.mentioned, cr.position, cr.excerpt,
              cr.competitors_mentioned, cr.created_at,
              cr.citation_test_id AS test_id
         FROM citation_results cr
        WHERE cr.citation_test_id = ANY($1::uuid[])
          AND (cr.is_false_positive IS NULL OR cr.is_false_positive = FALSE)
        ORDER BY cr.query, cr.platform, cr.created_at DESC`,
      [testIds],
    );

    const currentRows = rawRows.filter((r) => r.test_id === currentTestId);
    const previousRows = previousTestId ? rawRows.filter((r) => r.test_id === previousTestId) : [];
    const currentMap = buildPairMap(currentRows);
    const previousMap = buildPairMap(previousRows);

    // Best-effort source enrichment from visibility_events, matched by prompt.
    const sourcesByPrompt = await fetchSourcesByPrompt(
      pool,
      url,
      Array.from(new Set(currentRows.map((r) => r.query))),
    );

    const rows: LlmTrackerRow[] = [];
    for (const [key, agg] of currentMap) {
      const prev = previousMap.get(key);
      const movement: LlmTrackerRow['movement'] =
        prev == null
          ? 'stable'
          : agg.cited && !prev.cited
            ? 'gained'
            : !agg.cited && prev.cited
              ? 'lost'
              : 'stable';
      const topBrands = rankByFrequency(agg.brands, 5);
      const visibility = agg.cited
        ? Math.min(
          100,
          60 + Math.min(40, agg.count * 10) + (agg.bestRank && agg.bestRank <= 3 ? 10 : 0),
        )
        : 0;
      rows.push({
        prompt: agg.prompt,
        engine: agg.engine,
        cited: agg.cited,
        rank: agg.bestRank,
        sentiment: deriveSentiment(agg.cited, agg.excerpt),
        visibility: Math.min(100, visibility),
        topBrands,
        brandCount: topBrands.length,
        topSources: sourcesByPrompt.get(agg.prompt) ?? [],
        excerpt: agg.excerpt,
        movement,
      });
    }

    rows.sort(
      (a, b) =>
        a.prompt.localeCompare(b.prompt) || ENGINES.indexOf(a.engine) - ENGINES.indexOf(b.engine),
    );

    const prompts = new Set(rows.map((r) => r.prompt));
    const citedRows = rows.filter((r) => r.cited).length;
    const meanVisibility = rows.length
      ? Math.round(rows.reduce((s, r) => s + r.visibility, 0) / rows.length)
      : 0;

    const surface: LlmTrackerSurface = {
      entity: url,
      url,
      rows,
      generatedAt: new Date().toISOString(),
      totalPrompts: prompts.size,
      citedRows,
      meanVisibility,
      engines: ENGINES,
      hasData: rows.length > 0,
    };

    emitBackboneEvent('llm_tracker.surface.built', {
      source: 'heatmap',
      userId,
      domain: url,
      totalPrompts: surface.totalPrompts,
      citedRows: surface.citedRows,
    });

    return surface;
  } catch (err) {
    if (isMissingRelationError(err)) {
      console.warn('[LlmTracker] Missing relation, returning empty tracker:', (err as Error).message);
      return emptyTracker(url);
    }
    throw err;
  }
}

async function fetchSourcesByPrompt(
  pool: ReturnType<typeof getPool>,
  url: string,
  prompts: string[],
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (prompts.length === 0) return out;
  try {
    const host = hostOf(url);
    const { rows } = await pool.query<{ prompt: string; cited_sources: string[] }>(
      `SELECT prompt, cited_sources
         FROM visibility_events
        WHERE prompt = ANY($1::text[])
          AND (entity ILIKE $2 OR entity ILIKE $3)
        ORDER BY created_at DESC
        LIMIT 500`,
      [prompts, `%${host}%`, `%${url}%`],
    );
    const acc = new Map<string, string[]>();
    for (const r of rows) {
      const list = acc.get(r.prompt) ?? [];
      list.push(...(Array.isArray(r.cited_sources) ? r.cited_sources : []));
      acc.set(r.prompt, list);
    }
    for (const [p, list] of acc) out.set(p, rankByFrequency(list.map(domainOf), 5));
  } catch (err) {
    if (!isMissingRelationError(err)) {
      console.warn('[LlmTracker] source enrich failed:', (err as Error).message);
    }
  }
  return out;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
}
function domainOf(s: string): string {
  try {
    return new URL(s).host.replace(/^www\./, '');
  } catch {
    return s;
  }
}

function emptyTracker(url: string): LlmTrackerSurface {
  return {
    entity: url,
    url,
    rows: [],
    generatedAt: new Date().toISOString(),
    totalPrompts: 0,
    citedRows: 0,
    meanVisibility: 0,
    engines: ENGINES,
    hasData: false,
  };
}

function isMissingRelationError(err: unknown): boolean {
  const message =
    typeof err === 'object' && err !== null
      ? String((err as { message?: string }).message || '')
      : String(err || '');
  return /relation .* does not exist/i.test(message);
}
