/**
 * AI model invocation telemetry.
 *
 * recordModelInvocation() is called (best-effort, never throws) after every model
 * call. It writes a raw row to model_invocations and updates the per-(model,org,day)
 * rollup in model_usage_daily. The rollup powers SLA queries (§1), token-anomaly
 * detection (§2), and usage→billing reconciliation (§4).
 *
 * Cite Ledger: OpenTelemetry semantic conventions (span attrs model_id/agent.type)
 * and the Google SRE error-budget model inform the success-rate + latency design.
 */
import { getPool, dbConfigured } from './postgresql.js';

// Postgres PRIMARY KEY columns cannot be NULL; system (no-org) calls roll up under
// this sentinel so the ON CONFLICT upsert always matches.
const NIL_ORG = '00000000-0000-0000-0000-000000000000';

export interface ModelInvocationRecord {
  requestId?: string | null;
  traceId?: string | null;
  orgId?: string | null;
  userId?: string | null;
  provider: string;
  modelId: string;
  modelVersion?: string | null;
  purpose?: string | null;
  httpStatus?: number | null;
  errorCode?: string | null;
  success: boolean;
  latencyMs?: number | null;
  tokensPrompt?: number;
  tokensCompletion?: number;
  tokensTotal?: number;
}

export async function recordModelInvocation(rec: ModelInvocationRecord): Promise<void> {
  if (!dbConfigured || !rec?.modelId) return;
  const tp = Math.max(0, Math.round(Number(rec.tokensPrompt || 0)));
  const tc = Math.max(0, Math.round(Number(rec.tokensCompletion || 0)));
  const tt = Math.max(0, Math.round(Number(rec.tokensTotal || tp + tc)));
  const latency = rec.latencyMs != null && Number.isFinite(Number(rec.latencyMs))
    ? Math.max(0, Math.round(Number(rec.latencyMs)))
    : null;
  try {
    const pool = getPool();
    await pool.query(
      `INSERT INTO model_invocations
         (request_id, trace_id, org_id, user_id, provider, model_id, model_version, purpose,
          http_status, error_code, success, latency_ms, tokens_prompt, tokens_completion, tokens_total)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [
        rec.requestId ?? null, rec.traceId ?? null, rec.orgId ?? null, rec.userId ?? null,
        rec.provider || 'unknown', rec.modelId, rec.modelVersion ?? null, rec.purpose ?? null,
        rec.httpStatus ?? null, rec.errorCode ?? null, Boolean(rec.success), latency, tp, tc, tt,
      ],
    );
    await pool.query(
      `INSERT INTO model_usage_daily
         (day, model_id, org_id, requests, successes, failures,
          tokens_prompt, tokens_completion, tokens_total, latency_ms_sum, latency_ms_max, updated_at)
       VALUES (CURRENT_DATE, $1, $2, 1, $3, $4, $5, $6, $7, $8, $9, NOW())
       ON CONFLICT (day, model_id, org_id) DO UPDATE SET
         requests = model_usage_daily.requests + 1,
         successes = model_usage_daily.successes + $3,
         failures = model_usage_daily.failures + $4,
         tokens_prompt = model_usage_daily.tokens_prompt + $5,
         tokens_completion = model_usage_daily.tokens_completion + $6,
         tokens_total = model_usage_daily.tokens_total + $7,
         latency_ms_sum = model_usage_daily.latency_ms_sum + $8,
         latency_ms_max = GREATEST(model_usage_daily.latency_ms_max, $9),
         updated_at = NOW()`,
      [rec.modelId, rec.orgId ?? NIL_ORG, rec.success ? 1 : 0, rec.success ? 0 : 1, tp, tc, tt, latency ?? 0, latency ?? 0],
    );
  } catch (err: any) {
    console.warn('[ModelTelemetry] record failed (non-fatal):', err?.message || err);
  }
}

export interface ModelReliabilityRow {
  model_id: string;
  requests: number;
  success_rate: number;   // 0..1
  error_rate: number;     // 0..1
  avg_latency_ms: number;
  p95_latency_ms: number;
  tokens_total: number;
}

/**
 * §1 — per-model success rate + latency over a rolling window. P95 is computed from
 * raw rows (percentile_cont); volume/token totals come from the same raw window.
 */
export async function getModelReliabilitySnapshot(windowHours = 24): Promise<{
  generatedAt: string;
  windowHours: number;
  models: ModelReliabilityRow[];
}> {
  const empty = { generatedAt: new Date().toISOString(), windowHours, models: [] as ModelReliabilityRow[] };
  if (!dbConfigured) return empty;
  try {
    const { rows } = await getPool().query(
      `SELECT
         model_id,
         COUNT(*)::int AS requests,
         AVG(CASE WHEN success THEN 1 ELSE 0 END)::float AS success_rate,
         AVG(latency_ms)::float AS avg_latency_ms,
         COALESCE(percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms), 0)::float AS p95_latency_ms,
         COALESCE(SUM(tokens_total), 0)::bigint AS tokens_total
       FROM model_invocations
       WHERE created_at >= NOW() - ($1 || ' hours')::interval
       GROUP BY model_id
       ORDER BY requests DESC`,
      [String(windowHours)],
    );
    return {
      generatedAt: new Date().toISOString(),
      windowHours,
      models: rows.map((r: any) => ({
        model_id: String(r.model_id),
        requests: Number(r.requests || 0),
        success_rate: Number(r.success_rate || 0),
        error_rate: 1 - Number(r.success_rate || 0),
        avg_latency_ms: Math.round(Number(r.avg_latency_ms || 0)),
        p95_latency_ms: Math.round(Number(r.p95_latency_ms || 0)),
        tokens_total: Number(r.tokens_total || 0),
      })),
    };
  } catch (err: any) {
    console.warn('[ModelTelemetry] reliability snapshot failed:', err?.message || err);
    return empty;
  }
}

export interface TokenAnomaly {
  model_id: string;
  org_id: string | null;
  today_tokens: number;
  baseline_mean: number;
  baseline_stddev: number;
  z_score: number;
  reason: 'zscore_spike' | 'absolute_cap';
}

/**
 * §2 — token anomaly detection. Z-score of today's token total vs the prior 7-day
 * baseline per (model, org), flagged at +3σ, plus an absolute hard cap to catch
 * slow-burn abuse that stays under the σ threshold (per the spec's stated risk).
 */
export async function detectTokenAnomalies(
  opts: { zThreshold?: number; absoluteDailyCap?: number } = {},
): Promise<TokenAnomaly[]> {
  if (!dbConfigured) return [];
  const z = Math.max(1, Number(opts.zThreshold ?? 3));
  const cap = Math.max(0, Number(opts.absoluteDailyCap ?? Number(process.env.MODEL_TOKEN_DAILY_CAP || 0)));
  try {
    const { rows } = await getPool().query(
      `WITH today AS (
         SELECT model_id, org_id, tokens_total
         FROM model_usage_daily WHERE day = CURRENT_DATE
       ),
       baseline AS (
         SELECT model_id, org_id,
                AVG(tokens_total)::float AS mean,
                COALESCE(stddev_samp(tokens_total), 0)::float AS stddev
         FROM model_usage_daily
         WHERE day >= CURRENT_DATE - INTERVAL '7 days' AND day < CURRENT_DATE
         GROUP BY model_id, org_id
       )
       SELECT t.model_id, t.org_id, t.tokens_total AS today_tokens,
              COALESCE(b.mean, 0) AS mean, COALESCE(b.stddev, 0) AS stddev
       FROM today t LEFT JOIN baseline b USING (model_id, org_id)`,
    );
    const anomalies: TokenAnomaly[] = [];
    for (const r of rows) {
      const today = Number(r.today_tokens || 0);
      const mean = Number(r.mean || 0);
      const stddev = Number(r.stddev || 0);
      const orgId = r.org_id === NIL_ORG ? null : (r.org_id ? String(r.org_id) : null);
      if (cap > 0 && today > cap) {
        anomalies.push({ model_id: String(r.model_id), org_id: orgId, today_tokens: today, baseline_mean: mean, baseline_stddev: stddev, z_score: stddev > 0 ? (today - mean) / stddev : 0, reason: 'absolute_cap' });
        continue;
      }
      if (stddev > 0) {
        const zScore = (today - mean) / stddev;
        if (zScore >= z) {
          anomalies.push({ model_id: String(r.model_id), org_id: orgId, today_tokens: today, baseline_mean: mean, baseline_stddev: stddev, z_score: zScore, reason: 'zscore_spike' });
        }
      }
    }
    return anomalies;
  } catch (err: any) {
    console.warn('[ModelTelemetry] anomaly detection failed:', err?.message || err);
    return [];
  }
}
