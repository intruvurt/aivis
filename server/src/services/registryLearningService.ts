/**
 * Registry learning, cross-scan priors fed into the next scan.
 *
 * The forensic pipeline writes per-scan derived state into authority_registry
 * (which sources align with / cite a domain) and autoScoreFixService writes
 * proven remediations into fix_pattern_registry. Individually those are
 * single-scan rollups. This service reads them ACROSS prior scans of the same
 * domain so a new audit starts with what the platform already learned:
 *
 *   • Known authoritative sources for the domain (averaged alignment, citation
 *     counts) → surfaced as "previously observed authorities" + used to
 *     prioritise recommendations toward sources that already cite this domain.
 *   • Proven fix patterns → the fix engine reuses high-success patches instead
 *     of regenerating. These are CROSS-SITE aggregates: fix_pattern_registry has
 *     one row per issue signature across every site, with no source-site column.
 *     They are not verified for this domain and are labelled that way.
 *
 * IMPORTANT: priors are ADDITIVE CONTEXT. They are never folded into the
 * deterministic rule score, same page evidence → same score, no drift. Priors
 * annotate the result and steer remediation/authority surfacing only, and every
 * prior is bound to the prior scans it was learned from (auditable).
 *
 * Best-effort: every query is guarded; a missing table or empty history returns
 * an empty prior, never an error into the audit pipeline.
 */
import { getPool, dbConfigured } from './postgresql.js';
import { CROSS_SITE_KEY } from './patternSiteSchema.js';

export interface LearnedAuthoritySource {
  sourceDomain: string;
  url: string;
  avgAlignment: number; // 0-1 averaged across prior scans
  totalCitations: number;
  totalMentions: number;
  observedInScans: number;
}

export interface LearnedFixPattern {
  issueSignature: string;
  bestPatchType: string | null;
  successRate: number; // 0-1
  attempts: number;
  /** Always 'cross_site': aggregated over every site that produced the attempts. */
  scope: 'cross_site';
  /** Never true here: the pattern was learned on other sites, not verified for this domain. */
  domainVerified: false;
  /** Source sites are not recorded per pattern, so they are not disclosed. */
  sourceSites: null;
}

/**
 * Maps fix_pattern_registry rows to priors. Pure, so the labelling is testable.
 * Every row is cross-site: the table is not filtered by domain.
 */
export function mapFixPatternRows(rows: ReadonlyArray<Record<string, unknown>>): LearnedFixPattern[] {
  return rows.map((r) => ({
    issueSignature: String(r.issue_signature || ''),
    bestPatchType: r.best_patch_type ? String(r.best_patch_type) : null,
    successRate: Number(Number(r.success_rate || 0).toFixed(4)),
    attempts: Number(r.attempts || 0),
    scope: 'cross_site' as const,
    domainVerified: false as const,
    sourceSites: null,
  }));
}

export interface DomainLearnedPriors {
  domain: string;
  hasHistory: boolean;
  priorScans: number;
  authorities: LearnedAuthoritySource[];
  fixPatterns: LearnedFixPattern[];
  /** Cheap one-line digest for logs / model context. */
  digest: string;
}

const EMPTY = (domain: string): DomainLearnedPriors => ({
  domain,
  hasHistory: false,
  priorScans: 0,
  authorities: [],
  fixPatterns: [],
  digest: '',
});

function domainOf(url: string): string {
  try {
    const u = new URL(url.startsWith('http') ? url : `https://${url}`);
    return u.hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return String(url || '').replace(/^www\./i, '').toLowerCase();
  }
}

/**
 * Load everything the platform has learned about a domain from prior scans.
 * Excludes the current scan id so a scan never learns from itself.
 */
export async function getDomainLearnedPriors(
  url: string,
  opts: { excludeScanId?: string; maxAuthorities?: number; maxPatterns?: number } = {},
): Promise<DomainLearnedPriors> {
  const domain = domainOf(url);
  if (!dbConfigured || !domain) return EMPTY(domain);

  const pool = getPool();
  const maxAuthorities = Math.max(1, opts.maxAuthorities ?? 12);
  const maxPatterns = Math.max(1, opts.maxPatterns ?? 12);

  try {
    // Prior scan count for this domain (history depth).
    const { rows: scanRows } = await pool
      .query(
        `SELECT COUNT(*)::int AS n
           FROM scan_runs
          WHERE domain = $1
            AND ($2::uuid IS NULL OR id <> $2::uuid)`,
        [domain, opts.excludeScanId || null],
      )
      .catch(() => ({ rows: [{ n: 0 }] as Array<{ n: number }> }));
    const priorScans = Number(scanRows[0]?.n || 0);
    if (priorScans === 0) return EMPTY(domain);

    // Authorities that align with / cite this domain, averaged across prior scans.
    const { rows: authRows } = await pool
      .query(
        `SELECT s.domain AS source_domain,
                s.url,
                AVG(ar.alignment_score)::float AS avg_alignment,
                SUM(ar.citations)::int        AS total_citations,
                SUM(ar.mentions)::int         AS total_mentions,
                COUNT(DISTINCT ar.scan_id)::int AS observed_in_scans
           FROM authority_registry ar
           JOIN scan_runs sr ON sr.id = ar.scan_id
           JOIN sources s    ON s.id = ar.source_id
          WHERE sr.domain = $1
            AND ($2::uuid IS NULL OR ar.scan_id <> $2::uuid)
          GROUP BY s.domain, s.url
         HAVING AVG(ar.alignment_score) > 0
          ORDER BY avg_alignment DESC, total_citations DESC
          LIMIT $3`,
        [domain, opts.excludeScanId || null, maxAuthorities],
      )
      .catch(() => ({ rows: [] as any[] }));

    const authorities: LearnedAuthoritySource[] = (authRows as any[]).map((r) => ({
      sourceDomain: String(r.source_domain || ''),
      url: String(r.url || ''),
      avgAlignment: Number(Number(r.avg_alignment || 0).toFixed(4)),
      totalCitations: Number(r.total_citations || 0),
      totalMentions: Number(r.total_mentions || 0),
      observedInScans: Number(r.observed_in_scans || 0),
    }));

    // Proven fix patterns: cross-site aggregate rows only (site_key '*'), tier-agnostic,
    // not filtered by domain. Per-site rows are never mixed into this digest.
    const { rows: patternRows } = await pool
      .query(
        `SELECT issue_signature, best_patch_type, success_rate, attempts
           FROM fix_pattern_registry
          WHERE attempts >= 2 AND success_rate >= 0.5
            AND site_key = $2
          ORDER BY success_rate DESC, attempts DESC
          LIMIT $1`,
        [maxPatterns, CROSS_SITE_KEY],
      )
      .catch(() => ({ rows: [] as any[] }));

    const fixPatterns: LearnedFixPattern[] = mapFixPatternRows(patternRows as Record<string, unknown>[]);

    const hasHistory = authorities.length > 0 || fixPatterns.length > 0;
    const digest = hasHistory
      ? `${priorScans} prior scan(s); ${authorities.length} known authorities` +
        (authorities[0] ? ` (top: ${authorities[0].sourceDomain} @ ${(authorities[0].avgAlignment * 100).toFixed(0)}%)` : '') +
        `; ${fixPatterns.length} cross-site fix pattern(s), not verified for this domain`
      : `${priorScans} prior scan(s); no derived authorities or fix patterns yet`;

    return { domain, hasHistory, priorScans, authorities, fixPatterns, digest };
  } catch (err: any) {
    console.warn(`[registryLearning] priors unavailable for ${domain} (non-fatal): ${err?.message || err}`);
    return EMPTY(domain);
  }
}
