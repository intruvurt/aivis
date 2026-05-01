/**
 * Fixpack Correlation Service
 *
 * Bridges the BRAG rule engine with the auto_score_fix_jobs table
 * to produce a correlation model: which structural blockers (by rule_id/brag_id)
 * cause the most score movement when resolved.
 *
 * Data sources:
 *   - auto_score_fix_jobs       → score_before, score_after, score_delta, status
 *   - audit_rule_results        → rule_id, family, passed, severity
 *   - audits                    → id, url, visibility_score
 *
 * Pipeline:
 *   1. Join completed fix jobs that have score_before + score_after
 *   2. For each job, load the audit_rule_results for the linked audit_id
 *   3. Group by rule_id, compute avg_score_delta, citation_acquisition_rate, n
 *   4. Cache in fixpack_correlation_cache (upsert) with TTL = 24h
 */

import { getPool } from './postgresql.js';

/* ── Types ─────────────────────────────────────────────────────────────── */

export interface BragCorrelationRow {
  rule_id: string;
  family: 'source' | 'signal' | 'fact' | 'relationship';
  title: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  /** Number of fix jobs that addressed this rule */
  fix_count: number;
  /** Average score delta when this rule's fix was applied */
  avg_score_delta: number;
  /** Max observed score delta */
  max_score_delta: number;
  /** % of jobs that produced score_after > score_before */
  citation_acquisition_rate: number;
  /** Average score before fix */
  avg_score_before: number;
  /** Average score after fix */
  avg_score_after: number;
}

export interface FixpackCorrelationReport {
  generated_at: string;
  total_fix_jobs_analysed: number;
  top_rules: BragCorrelationRow[];
  family_summary: Record<string, {
    rule_count: number;
    avg_delta: number;
    total_fixes: number;
  }>;
  model_version: 'fixpack_correlation_v1';
}

export interface FixpackTimelineDelta {
  domain: string;
  audit_id: string | null;
  rule_id: string | null;
  score_before: number;
  score_after: number;
  score_delta: number;
  fix_merged_at: string;
  citation_acquired: boolean;
}

/* ── Correlation computation ────────────────────────────────────────────── */

/**
 * Load completed fix jobs with score movement and join to their BRAG rules.
 * Returns correlation rows aggregated by rule_id.
 */
export async function computeFixpackCorrelation(userId?: string): Promise<FixpackCorrelationReport> {
  const pool = getPool();

  // Query: join completed jobs → audits → rule results
  // Scope to userId when provided (per-user insight), otherwise aggregate (admin/public)
  const userFilter = userId ? 'AND j.user_id = $1' : '';
  const params: unknown[] = userId ? [userId] : [];

  // Step 1: pull completed jobs with score deltas
  const jobsQuery = `
    SELECT
      j.id         AS job_id,
      j.user_id,
      j.audit_id,
      j.target_url,
      j.score_before,
      j.score_after,
      COALESCE(j.score_after, 0) - COALESCE(j.score_before, 0) AS score_delta,
      j.rescan_completed_at,
      j.status
    FROM auto_score_fix_jobs j
    WHERE j.status IN ('completed', 'pending_approval', 'approved')
      AND j.score_before IS NOT NULL
      AND j.score_after IS NOT NULL
      ${userFilter}
    ORDER BY j.created_at DESC
    LIMIT 500
  `;

  const { rows: jobs } = await pool.query(jobsQuery, params);

  if (!jobs.length) {
    return {
      generated_at: new Date().toISOString(),
      total_fix_jobs_analysed: 0,
      top_rules: [],
      family_summary: {},
      model_version: 'fixpack_correlation_v1',
    };
  }

  const auditIds = [...new Set(jobs.map((j: any) => j.audit_id).filter(Boolean))];

  // Step 2: load rule results for all linked audits in one query
  let ruleRows: any[] = [];
  if (auditIds.length > 0) {
    const { rows } = await pool.query(
      `SELECT
         arr.audit_id,
         arr.rule_id,
         COALESCE(arr.family, 'source') AS family,
         COALESCE(arr.title, arr.rule_id) AS title,
         COALESCE(arr.severity, 'medium') AS severity,
         arr.passed
       FROM audit_rule_results arr
       WHERE arr.audit_id = ANY($1)
         AND arr.passed = false`,
      [auditIds],
    );
    ruleRows = rows;
  }

  // Build audit_id → [rules] map
  const auditRuleMap = new Map<string, any[]>();
  for (const r of ruleRows) {
    if (!auditRuleMap.has(r.audit_id)) auditRuleMap.set(r.audit_id, []);
    auditRuleMap.get(r.audit_id)!.push(r);
  }

  // Step 3: aggregate by rule_id across all jobs
  const ruleAggregates = new Map<string, {
    family: string;
    title: string;
    severity: string;
    deltas: number[];
    score_befores: number[];
    score_afters: number[];
    acquistions: number;
  }>();

  for (const job of jobs) {
    const delta = Number(job.score_delta) || 0;
    const before = Number(job.score_before) || 0;
    const after = Number(job.score_after) || 0;
    const acquired = after > before ? 1 : 0;

    const rules = job.audit_id ? (auditRuleMap.get(job.audit_id) || []) : [];

    // If no rules linked, attribute to a synthetic "untracked" rule
    const appliedRules = rules.length > 0
      ? rules
      : [{ rule_id: 'untracked', family: 'source', title: 'Untracked Fix', severity: 'medium' }];

    for (const rule of appliedRules) {
      const rid = String(rule.rule_id || 'untracked');
      if (!ruleAggregates.has(rid)) {
        ruleAggregates.set(rid, {
          family: rule.family,
          title: rule.title,
          severity: rule.severity,
          deltas: [],
          score_befores: [],
          score_afters: [],
          acquistions: 0,
        });
      }
      const agg = ruleAggregates.get(rid)!;
      agg.deltas.push(delta);
      agg.score_befores.push(before);
      agg.score_afters.push(after);
      agg.acquistions += acquired;
    }
  }

  // Step 4: build sorted rows
  const correlationRows: BragCorrelationRow[] = [];
  for (const [rule_id, agg] of ruleAggregates.entries()) {
    const n = agg.deltas.length;
    const avg_score_delta = agg.deltas.reduce((s, v) => s + v, 0) / n;
    const max_score_delta = Math.max(...agg.deltas);
    const avg_score_before = agg.score_befores.reduce((s, v) => s + v, 0) / n;
    const avg_score_after = agg.score_afters.reduce((s, v) => s + v, 0) / n;
    correlationRows.push({
      rule_id,
      family: (agg.family || 'source') as BragCorrelationRow['family'],
      title: agg.title,
      severity: (agg.severity || 'medium') as BragCorrelationRow['severity'],
      fix_count: n,
      avg_score_delta: Math.round(avg_score_delta * 100) / 100,
      max_score_delta: Math.round(max_score_delta * 100) / 100,
      citation_acquisition_rate: Math.round((agg.acquistions / n) * 10000) / 100,
      avg_score_before: Math.round(avg_score_before * 100) / 100,
      avg_score_after: Math.round(avg_score_after * 100) / 100,
    });
  }

  // Sort by avg_score_delta descending
  correlationRows.sort((a, b) => b.avg_score_delta - a.avg_score_delta);

  // Family summary
  const familyMap: Record<string, { rule_count: number; avg_delta: number; total_fixes: number; delta_sum: number }> = {};
  for (const r of correlationRows) {
    if (!familyMap[r.family]) familyMap[r.family] = { rule_count: 0, avg_delta: 0, total_fixes: 0, delta_sum: 0 };
    familyMap[r.family].rule_count++;
    familyMap[r.family].total_fixes += r.fix_count;
    familyMap[r.family].delta_sum += r.avg_score_delta * r.fix_count;
  }
  const family_summary: Record<string, { rule_count: number; avg_delta: number; total_fixes: number }> = {};
  for (const [fam, v] of Object.entries(familyMap)) {
    family_summary[fam] = {
      rule_count: v.rule_count,
      total_fixes: v.total_fixes,
      avg_delta: v.total_fixes > 0 ? Math.round((v.delta_sum / v.total_fixes) * 100) / 100 : 0,
    };
  }

  return {
    generated_at: new Date().toISOString(),
    total_fix_jobs_analysed: jobs.length,
    top_rules: correlationRows.slice(0, 50),
    family_summary,
    model_version: 'fixpack_correlation_v1',
  };
}

/**
 * Load individual score timeline events with fix_id attribution.
 * Used for the per-domain time series view.
 */
export async function getFixpackTimeline(
  userId: string,
  url?: string,
  limit = 100,
): Promise<FixpackTimelineDelta[]> {
  const pool = getPool();

  const urlFilter = url ? 'AND LOWER(j.target_url) = LOWER($3)' : '';
  const params: unknown[] = [userId, limit];
  if (url) params.push(url);

  const { rows } = await pool.query(
    `SELECT
       j.target_url                                                 AS domain,
       j.audit_id,
       null::text                                                   AS rule_id,
       COALESCE(j.score_before, 0)::float                          AS score_before,
       COALESCE(j.score_after, 0)::float                           AS score_after,
       COALESCE(j.score_after, 0) - COALESCE(j.score_before, 0)   AS score_delta,
       COALESCE(j.rescan_completed_at, j.updated_at, j.created_at) AS fix_merged_at,
       (j.score_after > j.score_before)                            AS citation_acquired
     FROM auto_score_fix_jobs j
     WHERE j.user_id = $1
       AND j.status IN ('completed', 'pending_approval', 'approved')
       AND j.score_before IS NOT NULL
       ${urlFilter}
     ORDER BY fix_merged_at DESC
     LIMIT $2`,
    params,
  );

  return rows.map((r: any) => ({
    domain: r.domain,
    audit_id: r.audit_id,
    rule_id: r.rule_id,
    score_before: Number(r.score_before),
    score_after: Number(r.score_after),
    score_delta: Number(r.score_delta),
    fix_merged_at: r.fix_merged_at,
    citation_acquired: Boolean(r.citation_acquired),
  }));
}

/**
 * Public aggregate stats (no PII) for the correlation library page.
 * Returns platform-wide aggregates only, no user data.
 */
export async function getPublicCorrelationStats(): Promise<{
  total_fixes_analysed: number;
  avg_score_lift: number;
  top_rule_id: string | null;
  top_family: string | null;
  citation_acquisition_rate_pct: number;
}> {
  const pool = getPool();

  try {
    const { rows } = await pool.query(`
      SELECT
        COUNT(*)::int                                                         AS total,
        AVG(score_after - score_before)::float                               AS avg_lift,
        COUNT(*) FILTER (WHERE score_after > score_before)::float
          / NULLIF(COUNT(*), 0)                                              AS acq_rate
      FROM auto_score_fix_jobs
      WHERE status IN ('completed', 'pending_approval', 'approved')
        AND score_before IS NOT NULL
        AND score_after IS NOT NULL
    `);

    const row = rows[0];

    // Top rule by frequency
    const { rows: ruleRows } = await pool.query(`
      SELECT arr.rule_id, COALESCE(arr.family, 'source') AS family, COUNT(*) AS cnt
      FROM audit_rule_results arr
      JOIN auto_score_fix_jobs j ON j.audit_id = arr.audit_id
      WHERE j.status IN ('completed', 'pending_approval', 'approved')
        AND arr.passed = false
      GROUP BY arr.rule_id, arr.family
      ORDER BY cnt DESC
      LIMIT 1
    `);

    const topRule = ruleRows[0] || null;

    return {
      total_fixes_analysed: Number(row?.total || 0),
      avg_score_lift: Math.round(Number(row?.avg_lift || 0) * 100) / 100,
      top_rule_id: topRule?.rule_id ?? null,
      top_family: topRule?.family ?? null,
      citation_acquisition_rate_pct: Math.round(Number(row?.acq_rate || 0) * 10000) / 100,
    };
  } catch {
    return {
      total_fixes_analysed: 0,
      avg_score_lift: 0,
      top_rule_id: null,
      top_family: null,
      citation_acquisition_rate_pct: 0,
    };
  }
}
