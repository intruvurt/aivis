/**
 * Query Scan Route
 *
 * Handles POST /api/query-scan
 * Receives query context and triggers appropriate analysis engine
 * Records query metadata in audit and cite entries
 */

import { Router, Request, Response } from "express";
import { authRequired } from "../middleware/authRequired.js";
import { agentMeteringGate } from "../middleware/agentMeteringGate.js";
import { x402Gate } from "../middleware/x402Gate.js";
import { tieredRateLimit } from "../middleware/tieredRateLimiter.js";
import { intelligenceAnalyzeHandler } from "../controllers/intelligenceAnalyzeController.js";
import { getPool } from "../services/postgresql.js";
import { userCanAccessAudit } from "../services/auditAccess.js";

const router = Router();

/**
 * POST /api/query-scan
 *
 * Request body:
 * {
 *   url: string,
 *   query_slug: string,
 *   query_intent: string,
 *   priority: 'high' | 'normal'
 * }
 */
router.post(
  "/query-scan",
  authRequired,
  tieredRateLimit("analyze"),
  // x402 agent micropayment gate, OFF unless X402_ENABLED=true. When enabled,
  // returns a spec-compliant 402 with payment requirements (payTo = your wallet).
  x402Gate("audit_trigger"),
  agentMeteringGate("audit_trigger"),
  async (req: Request, res: Response) => {
    const { url, query_slug, query_intent, priority } = req.body || {};

    if (!url || !query_slug) {
      return res.status(400).json({
        error: "Missing url or query_slug",
        code: "INVALID_REQUEST",
      });
    }

    try {
      // Attach query context to request
      const queryPriority: "high" | "normal" =
        priority === "high" ? "high" : "normal";
      req.queryContext = {
        query_slug: String(query_slug).trim(),
        query_intent: String(query_intent || query_slug).trim(),
        query_priority: queryPriority,
      };

      // route through standard intelligence analyze
      // (which now records cite entries)
      req.body = { url };
      await intelligenceAnalyzeHandler(req, res);
    } catch (err) {
      console.error("[QueryScan] Error:", err);
      return res.status(500).json({
        error: "Query scan failed",
        code: "QUERY_SCAN_ERROR",
      });
    }
  },
);

/**
 * Log query interaction for analytics + feedback loop
 * POST /api/events/query
 */
router.post("/events/query", authRequired, async (req: Request, res: Response) => {
  const { query_slug, event, url, audit_id } = req.body || {};

  if (!query_slug || !event) {
    return res.status(400).json({ error: "Missing query_slug or event" });
  }

  try {
    const userId = (req as any).user?.id || "anonymous";
    const pool = getPool();

    // Log event
    await pool.query(
      `INSERT INTO query_analytics (query_slug, event, user_id, url, audit_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [query_slug, event, userId || null, url || null, audit_id || null],
    );

    res.json({ success: true });
  } catch (err) {
    console.error("[QueryAnalytics] Error:", err);
    res.status(500).json({ error: "Failed to log event" });
  }
});

/**
 * GET /api/query/:queryId/insights
 * Get persisted insight state for a generated query.
 */
router.get("/query/:queryId/insights", authRequired, async (req: Request, res: Response) => {
  const queryId = String(req.params.queryId || "").trim();

  if (!queryId) {
    return res.status(400).json({ error: "missing_query_id" });
  }

  try {
    const pool = getPool();

    // scan_queries -> scan_runs -> audits: only the audit's owner or workspace
    // members may read a query's citation insights.
    const userId = String((req as any).user?.id || "");
    const { rows: ownerRows } = await pool.query(
      `SELECT sr.audit_id::text AS audit_id
         FROM scan_queries sq
         JOIN scan_runs sr ON sr.id = sq.scan_id
        WHERE sq.id::text = $1
        LIMIT 1`,
      [queryId],
    );
    const ownerAuditId = ownerRows[0]?.audit_id ? String(ownerRows[0].audit_id) : "";
    if (!userId || !ownerAuditId || !(await userCanAccessAudit(ownerAuditId, userId, pool))) {
      return res.status(404).json({ error: "query_not_found" });
    }

    const { rows } = await pool.query(
      `WITH cached_query AS (
         SELECT
           sq.id::text AS id,
           sr.status,
           COALESCE(latest_ledger.last_citation_at, vr.updated_at, qc.updated_at, sq.created_at) AS last_run_at,
           COALESCE(qc.citation_count, ledger_counts.cite_count, 0)::int AS cite_count,
           COALESCE(top_sources.sources, '[]'::jsonb) AS top_sources
         FROM scan_queries sq
         JOIN scan_runs sr ON sr.id = sq.scan_id
         LEFT JOIN query_coverage qc ON qc.query_id = sq.id AND qc.scan_id = sq.scan_id
         LEFT JOIN visibility_registry vr ON vr.scan_id = sq.scan_id
         LEFT JOIN LATERAL (
           SELECT COUNT(*) FILTER (WHERE cited)::int AS cite_count
           FROM citation_ledger cl_count
           WHERE cl_count.query_id = sq.id
         ) ledger_counts ON TRUE
         LEFT JOIN LATERAL (
           SELECT MAX(created_at) AS last_citation_at
           FROM citation_ledger cl_latest
           WHERE cl_latest.query_id = sq.id
         ) latest_ledger ON TRUE
         LEFT JOIN LATERAL (
           SELECT COALESCE(
             jsonb_agg(
               jsonb_build_object('source', ranked_sources.domain, 'count', ranked_sources.cite_count)
               ORDER BY ranked_sources.cite_count DESC, ranked_sources.domain ASC
             ),
             '[]'::jsonb
           ) AS sources
           FROM (
             SELECT s.domain, COUNT(*)::int AS cite_count
             FROM citation_ledger cl_top
             JOIN sources s ON s.id = cl_top.source_id
             WHERE cl_top.query_id = sq.id AND cl_top.cited
             GROUP BY s.domain
             ORDER BY cite_count DESC, s.domain ASC
             LIMIT 5
           ) ranked_sources
         ) top_sources ON TRUE
         WHERE sq.id::text = $1
       ), registry_entry AS (
         SELECT
           vr.scan_id::text,
           ROUND((
             COALESCE(vr.answer_presence, 0) * 0.4
             + COALESCE(vr.citation_coverage, 0) * 0.4
             + COALESCE(vr.authority_alignment, 0) * 0.2
           )::numeric, 4)::float AS score,
           jsonb_build_object(
             'answerPresence', vr.answer_presence,
             'citationCoverage', vr.citation_coverage,
             'authorityAlignment', vr.authority_alignment,
             'entityClarity', vr.entity_clarity
           ) AS influence_factors
         FROM visibility_registry vr
         JOIN scan_queries sq ON sq.scan_id = vr.scan_id
         WHERE sq.id::text = $1
         LIMIT 1
       )
       SELECT
         cq.id,
         cq.status,
         cq.last_run_at,
         cq.cite_count,
         cq.top_sources,
         re.score AS registry_score,
         re.influence_factors AS registry_influence
       FROM cached_query cq
       LEFT JOIN registry_entry re ON TRUE`,
      [queryId],
    );

    const cachedQuery = rows[0];

    if (!cachedQuery) {
      return res.status(404).json({ error: "query_not_found" });
    }

    return res.json({
      queryId,
      status: cachedQuery.status,
      lastRunAt: cachedQuery.last_run_at,
      registryScore: cachedQuery.registry_score ?? null,
      registryInfluence: cachedQuery.registry_influence ?? null,
      citeCount: cachedQuery.cite_count,
      topSources: cachedQuery.top_sources,
    });
  } catch (err) {
    console.error("[QueryInsight] Error:", err);
    return res.status(500).json({ error: "query_insight_failed" });
  }
});

export const queryScanRoutes = router;
