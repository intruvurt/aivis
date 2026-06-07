/**
 * Audit citation measurement.
 *
 * Bridges the audit's per-engine scores to REAL citation-test data. When a recent
 * citation test exists for a URL, the audit shows measured per-engine citation
 * rates (basis: 'measured'/'partial') instead of the evidence-derived estimate
 * (basis: 'estimated'). This is the read side — pure DB reads, no API spend.
 *
 * The live-query trigger (which costs real API calls per engine) is gated and
 * lives behind eligibility + an explicit cost switch; see isMeasurementEligible.
 */

import { getPool } from './postgresql.js';
import { testMultipleQueries, calculateCitationSummary } from './citationTester.js';
import { buildCitationReadinessOperatorQueries } from './searchOperatorIntelligence.js';
import { recordMentionTrendSnapshot } from './citationIntelligenceService.js';
import type { CanonicalTier } from '../../../shared/types.js';

export const CITATION_ENGINES = ['chatgpt', 'perplexity', 'claude', 'google_ai'] as const;
export type CitationEngine = (typeof CITATION_ENGINES)[number];

const MEASURE_WINDOW_DAYS = 45;

export type PlatformScoreBasis = 'measured' | 'partial' | 'estimated';

export interface MeasuredPlatformScores {
  scores: Record<CitationEngine, number>;
  basis: 'measured' | 'partial';
  enginesCovered: number;
  sampleSize: number;
}

/**
 * Real per-engine citation rate for a URL, from the most recent citation tests
 * (last MEASURE_WINDOW_DAYS). Score per engine = % of tested queries where the
 * brand was mentioned on that engine. Returns null when no test data exists.
 */
export async function loadMeasuredPlatformScores(
  userId: string | null | undefined,
  url: string | null | undefined,
): Promise<MeasuredPlatformScores | null> {
  if (!userId || !url) return null;
  try {
    const { rows } = await getPool().query<{ platform: string; score: number; n: number }>(
      `SELECT cr.platform,
              ROUND(AVG(CASE WHEN cr.mentioned THEN 100.0 ELSE 0 END))::int AS score,
              COUNT(*)::int AS n
         FROM citation_results cr
         JOIN citation_tests ct ON ct.id = cr.citation_test_id
        WHERE ct.user_id = $1
          AND ct.url = $2
          AND cr.created_at > NOW() - ($3::int * INTERVAL '1 day')
        GROUP BY cr.platform`,
      [userId, url, MEASURE_WINDOW_DAYS],
    );
    if (!rows.length) return null;

    const scores: Record<CitationEngine, number> = { chatgpt: 0, perplexity: 0, claude: 0, google_ai: 0 };
    let covered = 0;
    let sampleSize = 0;
    for (const r of rows) {
      const engine = String(r.platform || '').toLowerCase() as CitationEngine;
      if ((CITATION_ENGINES as readonly string[]).includes(engine)) {
        scores[engine] = Number(r.score) || 0;
        sampleSize += Number(r.n) || 0;
        covered += 1;
      }
    }
    if (covered === 0) return null;
    return {
      scores,
      basis: covered === CITATION_ENGINES.length ? 'measured' : 'partial',
      enginesCovered: covered,
      sampleSize,
    };
  } catch {
    return null; // never let measurement-read failure affect the audit
  }
}

/**
 * Whether to run a LIVE per-engine citation test during an audit. This is the
 * cost gate: live tests call AI providers per engine, so they are restricted to
 * higher paid tiers AND require AUDIT_AUTO_CITATION_TEST=true to be enabled at
 * all. Default is off so no audit silently incurs per-engine API spend.
 */
export function isMeasurementEligible(tier: CanonicalTier): boolean {
  if (String(process.env.AUDIT_AUTO_CITATION_TEST || '').trim().toLowerCase() !== 'true') return false;
  return tier === 'signal' || tier === 'agency' || tier === 'scorefix';
}

/** True when a recent test already exists, so the live trigger can dedupe. */
export async function hasRecentCitationTest(userId: string, url: string): Promise<boolean> {
  if (!userId || !url) return true; // be conservative — skip triggering
  try {
    const { rows } = await getPool().query<{ exists: boolean }>(
      `SELECT EXISTS(
         SELECT 1 FROM citation_tests
          WHERE user_id = $1 AND url = $2
            AND created_at > NOW() - ($3::int * INTERVAL '1 day')
       ) AS exists`,
      [userId, url, MEASURE_WINDOW_DAYS],
    );
    return Boolean(rows[0]?.exists);
  } catch {
    return true; // on error, do not trigger (avoid duplicate spend)
  }
}

const MAX_PROBE_QUERIES = 3;

function brandFromUrl(url: string): string {
  try {
    const host = new URL(url.startsWith('http') ? url : `https://${url}`).hostname.replace(/^www\./i, '');
    return host.split('.')[0] || host;
  } catch {
    return '';
  }
}

/**
 * Fire-and-forget LIVE per-engine citation probe for an audited URL. Self-gating:
 * does nothing unless AUDIT_AUTO_CITATION_TEST=true AND the tier is eligible AND
 * no recent test exists. Bounded to MAX_PROBE_QUERIES to cap per-audit API spend.
 * Persists into citation_tests/citation_results so the next audit reads measured
 * per-engine rates via loadMeasuredPlatformScores(). Never throws to the caller.
 */
export async function triggerLiveCitationMeasurement(args: {
  userId: string;
  workspaceId: string | null;
  url: string;
  tier: CanonicalTier;
  brandName?: string;
}): Promise<void> {
  try {
    if (!isMeasurementEligible(args.tier)) return;
    // First-party keys (OpenAI/Anthropic/Gemini) take priority inside the tester;
    // OpenRouter is the fallback. Proceed if ANY provider is configured.
    const openRouterKey = process.env.OPENROUTER_API_KEY || '';
    const hasAnyProvider =
      openRouterKey || process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY ||
      process.env.ANTHROPIC_API_KEY || process.env.GEMINI_API_KEY;
    if (!hasAnyProvider || !args.userId || !args.url) return;
    if (await hasRecentCitationTest(args.userId, args.url)) return;

    const brand = (args.brandName || brandFromUrl(args.url)).trim();
    if (!brand) return;
    const queries = buildCitationReadinessOperatorQueries(brand).filter(Boolean).slice(0, MAX_PROBE_QUERIES);
    if (queries.length === 0) return;

    const pool = getPool();
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO citation_tests (user_id, workspace_id, url, queries, status, query_source)
       VALUES ($1, $2, $3, $4, 'running', 'system_generated')
       RETURNING id`,
      [args.userId, args.workspaceId, args.url, JSON.stringify(queries)],
    );
    const testId = rows[0]?.id;
    if (!testId) return;

    const results = await testMultipleQueries(queries, brand, args.url, [...CITATION_ENGINES], [], openRouterKey);

    for (const tr of results) {
      for (const r of tr.results) {
        await pool.query(
          `INSERT INTO citation_results (citation_test_id, query, platform, mentioned, position, excerpt)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [testId, tr.query, r.platform, Boolean(r.mentioned), Number(r.position) || 0, String(r.excerpt || '').slice(0, 2000)],
        ).catch(() => undefined);
      }
    }

    const summary = calculateCitationSummary(results);
    const allResults = results.flatMap((tr) => tr.results);
    await recordMentionTrendSnapshot(
      args.userId, args.url, testId,
      summary.mention_rate, allResults.length, allResults.filter((r) => r.mentioned).length,
      summary.platforms,
    ).catch(() => undefined);
    await pool.query(
      `UPDATE citation_tests SET status = 'completed', summary = $2 WHERE id = $1`,
      [testId, JSON.stringify(summary)],
    ).catch(() => undefined);
  } catch (err) {
    console.warn('[audit-measurement] live probe failed:', err instanceof Error ? err.message : String(err));
  }
}
