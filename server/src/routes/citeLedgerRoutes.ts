/**
 * CITE LEDGER API ROUTES
 * =====================================================================
 * Exposes the cite ledger pipeline data for authenticated users.
 *
 * Routes:
 *   GET  /api/cite-ledger/user/summary         → entity-scoped summary (all runs)
 *   GET  /api/cite-ledger/audit/:auditRunId     → cite entries for one run
 *   POST /api/cite-ledger/pipeline/run          → trigger pipeline for an audit
 */

import { Router } from "express";
import {
  getCiteLedgerForRun,
  getCiteLedgerRunEntryCount,
  getEvidenceLedgerProjectionForAudit,
  getPublicLedgerViewForAudit,
  getEntityCiteLedgerSummary,
  runCiteLedgerPipeline,
} from "../services/citeLedgerService.js";
import { userOwnsEntity, getUserEntities, getDriftHistory, getLatestDriftScore } from "../services/entityService.js";
import { authRequired } from "../middleware/authRequired.js";
import { getPool } from "../services/postgresql.js";
import { parseBoundedPagination } from "../lib/pagination.js";
import { meetsMinimumTier } from '@aivis/shared-types/server';
import type { CanonicalTier, LegacyTier } from '@aivis/shared-types';

export const citeLedgerRoutes = Router();

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ROUTE_SLOW_MS = 250;

function logRouteTiming(
  route: string,
  startedMs: number,
  context: Record<string, unknown>,
) {
  const elapsedMs = Date.now() - startedMs;
  const payload = { route, elapsed_ms: elapsedMs, ...context };
  if (elapsedMs >= ROUTE_SLOW_MS) {
    console.warn("[RouteTiming] Slow route", payload);
    return;
  }
  console.info("[RouteTiming]", payload);
}

async function userCanAccessAudit(auditId: string, userId: string): Promise<boolean> {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT 1
       FROM audits a
      WHERE a.id = $1
        AND (
          a.user_id = $2
          OR EXISTS (
            SELECT 1
              FROM workspace_members wm
             WHERE wm.workspace_id = a.workspace_id
               AND wm.user_id = $2
          )
        )
      LIMIT 1`,
    [auditId, userId],
  );
  return rows.length > 0;
}

function requireAlignmentOrHigher(req: any, res: any, next: any) {
  const userTier = (req.user?.tier || "observer") as CanonicalTier | LegacyTier;
  if (!meetsMinimumTier(userTier, "alignment")) {
    return res.status(403).json({
      error: "Cite Ledger access requires Alignment tier or higher.",
      code: "TIER_INSUFFICIENT",
      requiredTier: "alignment",
    });
  }
  next();
}

// ── GET /api/cite-ledger/audit/:auditRunId ────────────────────────────────────
citeLedgerRoutes.get(
  "/audit/:auditId/projection",
  authRequired,
  requireAlignmentOrHigher,
  async (req, res) => {
    const startedMs = Date.now();
    try {
      const userId = String((req as any).user?.id || "").trim();
      const auditId = String(req.params.auditId || "").trim();
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      if (!auditId) {
        return res.status(400).json({ error: "auditId is required" });
      }
      if (!(await userCanAccessAudit(auditId, userId))) {
        return res.status(404).json({ error: "Audit not found" });
      }

      const projection = await getEvidenceLedgerProjectionForAudit(auditId);
      if (!projection) {
        const response = {
          success: true,
          projection: null,
          message: "No ledger projection available for audit yet",
        };
        logRouteTiming("/api/cite-ledger/audit/:auditId/projection", startedMs, {
          user_id: userId,
          audit_id: auditId,
          projection_found: false,
        });
        return res.json(response);
      }

      logRouteTiming("/api/cite-ledger/audit/:auditId/projection", startedMs, {
        user_id: userId,
        audit_id: auditId,
        projection_found: true,
      });
      return res.json({ success: true, projection });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to fetch evidence ledger projection";
      return res.status(500).json({ error: msg });
    }
  },
);

citeLedgerRoutes.get(
  "/audit/:auditId/public-view",
  authRequired,
  requireAlignmentOrHigher,
  async (req, res) => {
    const startedMs = Date.now();
    try {
      const userId = String((req as any).user?.id || "").trim();
      const auditId = String(req.params.auditId || "").trim();
      const redactionLevel = String(req.query.redaction || "balanced").trim().toLowerCase();

      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      if (!auditId) {
        return res.status(400).json({ error: "auditId is required" });
      }
      if (!(await userCanAccessAudit(auditId, userId))) {
        return res.status(404).json({ error: "Audit not found" });
      }

      const level = redactionLevel === "strict" ? "strict" : "balanced";
      const ledgerView = await getPublicLedgerViewForAudit(auditId, level);

      if (!ledgerView) {
        const response = {
          success: true,
          public_view: null,
          message: "No public ledger entries available for this audit yet",
        };
        logRouteTiming("/api/cite-ledger/audit/:auditId/public-view", startedMs, {
          user_id: userId,
          audit_id: auditId,
          redaction: level,
          public_view_found: false,
        });
        return res.json(response);
      }

      logRouteTiming("/api/cite-ledger/audit/:auditId/public-view", startedMs, {
        user_id: userId,
        audit_id: auditId,
        redaction: level,
        public_view_found: true,
      });
      return res.json({ success: true, public_view: ledgerView });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to fetch public ledger view";
      return res.status(500).json({ error: msg });
    }
  },
);

citeLedgerRoutes.get(
  "/audit/:auditRunId",
  authRequired,
  requireAlignmentOrHigher,
  async (req, res) => {
    const startedMs = Date.now();
    try {
      const userId = String((req as any).user?.id || "").trim();
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const { auditRunId } = req.params;
      if (!auditRunId || typeof auditRunId !== "string") {
        return res.status(400).json({ error: "auditRunId is required" });
      }
      if (!UUID_RE.test(auditRunId.trim())) {
        return res.status(400).json({ error: "Invalid auditRunId format" });
      }
      if (!(await userCanAccessAudit(auditRunId.trim(), userId))) {
        return res.status(404).json({ error: "Audit not found" });
      }
      const { limit, offset } = parseBoundedPagination(req.query as any, {
        defaultLimit: 100,
        maxLimit: 200,
      });
      const [entries, total] = await Promise.all([
        getCiteLedgerForRun(auditRunId, { limit, offset }),
        getCiteLedgerRunEntryCount(auditRunId),
      ]);
      const hasMore = offset + entries.length < total;
      logRouteTiming("/api/cite-ledger/audit/:auditRunId", startedMs, {
        user_id: userId,
        audit_id: auditRunId,
        total,
        returned: entries.length,
        limit,
        offset,
      });
      return res.json({
        auditRunId,
        entries,
        count: entries.length,
        total,
        limit,
        offset,
        hasMore,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to fetch cite ledger";
      return res.status(500).json({ error: msg });
    }
  },
);

// ── GET /api/cite-ledger/entity/:entityId/summary ─────────────────────────────
citeLedgerRoutes.get(
  "/entity/:entityId/summary",
  authRequired,
  requireAlignmentOrHigher,
  async (req, res) => {
    const startedMs = Date.now();
    try {
      const userId = String((req as any).user?.id || "").trim();
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const { entityId } = req.params;
      if (!entityId || typeof entityId !== "string") {
        return res.status(400).json({ error: "entityId is required" });
      }
      // TENANT-SCOPED: verify entity belongs to the requesting user before returning ledger data
      if (!(await userOwnsEntity(userId, entityId))) {
        return res.status(404).json({ error: "Not found" });
      }
      const summary = await getEntityCiteLedgerSummary(entityId);
      logRouteTiming("/api/cite-ledger/entity/:entityId/summary", startedMs, {
        entity_id: entityId,
        rows: Array.isArray(summary) ? summary.length : 0,
      });
      return res.json({ entityId, summary });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to fetch entity summary";
      return res.status(500).json({ error: msg });
    }
  },
);

// ── POST /api/cite-ledger/pipeline/run ────────────────────────────────────────
citeLedgerRoutes.post(
  "/pipeline/run",
  authRequired,
  requireAlignmentOrHigher,
  async (req, res) => {
    try {
      // SECURITY: userId is the authenticated identity, never a client-supplied value.
      // Trusting req.body.userId here would let any alignment-tier caller write
      // cite-ledger pipeline data attributed to another user (broken object-level auth).
      const userId = String((req as any).user?.id || "").trim();
      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const { domain, url, auditRunId, score, evidenceCount, scoreSource, brandName } =
        req.body as {
          domain: string;
          url: string;
          auditRunId: string;
          score: number;
          evidenceCount: number;
          scoreSource: string;
          brandName?: string;
        };

      if (!domain || !url || !auditRunId || score === undefined || evidenceCount === undefined) {
        return res.status(400).json({ error: "Missing required fields: domain, url, auditRunId, score, evidenceCount" });
      }

      // Caller must own the audit being attached to the ledger — prevents writing
      // ledger entries against another tenant's audit run.
      if (!(await userCanAccessAudit(auditRunId, userId))) {
        return res.status(403).json({ error: "You do not have access to this audit run" });
      }

      // Fire-and-forget, pipeline logs internally
      runCiteLedgerPipeline({ userId, domain, url, auditRunId, score, evidenceCount, scoreSource: scoreSource || "manual", brandName }).catch(() => { });

      return res.json({ queued: true, auditRunId });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Pipeline trigger failed";
      return res.status(500).json({ error: msg });
    }
  },
);

// ── GET /api/cite-ledger/entities — user's registered entities ─────────────────
citeLedgerRoutes.get(
  "/entities",
  authRequired,
  requireAlignmentOrHigher,
  async (req, res) => {
    try {
      const userId = String((req as any).user?.id || "").trim();
      if (!userId) return res.status(401).json({ error: "Authentication required" });
      const entities = await getUserEntities(userId);
      res.json({ entities });
    } catch (err) {
      console.error("[cite-ledger] GET /entities error:", err instanceof Error ? err.message : err);
      res.status(500).json({ error: "Failed to fetch entities" });
    }
  },
);

// ── GET /api/cite-ledger/drift/:entityId — drift score history ────────────────
citeLedgerRoutes.get(
  "/drift/:entityId",
  authRequired,
  requireAlignmentOrHigher,
  async (req, res) => {
    try {
      const userId = String((req as any).user?.id || "").trim();
      if (!userId) return res.status(401).json({ error: "Authentication required" });
      const eid = String(req.params.entityId || "").trim();
      if (!UUID_RE.test(eid)) return res.status(400).json({ error: "Invalid entityId format" });
      if (!(await userOwnsEntity(userId, eid))) {
        return res.status(404).json({ error: "Entity not found" });
      }
      const [history, latest] = await Promise.all([getDriftHistory(eid), getLatestDriftScore(eid)]);
      res.json({ entity_id: eid, latest, history });
    } catch (err) {
      console.error("[cite-ledger] GET /drift error:", err instanceof Error ? err.message : err);
      res.status(500).json({ error: "Failed to fetch drift history" });
    }
  },
);

export default citeLedgerRoutes;

