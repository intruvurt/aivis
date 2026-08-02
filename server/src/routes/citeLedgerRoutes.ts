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
import { createHash } from 'crypto';
import multer from 'multer';
import {
  getCiteLedgerForRun,
  getCiteLedgerRunEntryCount,
  getEvidenceLedgerProjectionForAudit,
  getPublicLedgerViewForAudit,
  getEntityCiteLedgerSummary,
  runCiteLedgerPipeline,
} from "../services/citeLedgerService.js";
import { loadAccessibleAudit, userCanAccessAudit } from "../services/auditAccess.js";
import { userOwnsEntity, getUserEntities, getDriftHistory, getLatestDriftScore } from "../services/entityService.js";
import {
  ingestMultimodalEvidence,
  estimateEvidenceCreditsForUpload,
  type MultimodalInputKind,
} from '../services/multimodalIngestionService.js';
import {
  commitEvidenceCreditReservation,
  getDefaultWorkspaceIdForUser,
  releaseEvidenceCreditReservation,
  reserveEvidenceCredits,
} from '../services/entitlements.js';
import { authRequired } from "../middleware/authRequired.js";
import { parseBoundedPagination } from "../lib/pagination.js";
import { meetsMinimumTier } from '@aivis/shared-types/server';
import type { CanonicalTier, LegacyTier } from '@aivis/shared-types';

export const citeLedgerRoutes = Router();

const multimodalUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: 1,
    fileSize: 15 * 1024 * 1024,
  },
});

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

function maxPdfPagesForTier(tier: string): number {
  switch (String(tier || 'observer').toLowerCase()) {
    case 'starter': return 100;
    case 'alignment': return 300;
    case 'signal': return 1000;
    case 'agency': return 5000;
    case 'scorefix': return 500;
    default: return 0;
  }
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

// ── POST /api/cite-ledger/multimodal/ingest ─────────────────────────────────
// Authenticated OCR/PDF intake path that writes immutable evidence rows and
// enqueues extracted text into the raw-document processing queue.
citeLedgerRoutes.post(
  '/multimodal/ingest',
  authRequired,
  requireAlignmentOrHigher,
  multimodalUpload.single('file'),
  async (req, res) => {
    let reserved = false;
    let committed = false;
    let workspaceId: string | null = null;
    let reservationKey = '';
    try {
      const userId = String((req as any).user?.id || '').trim();
      if (!userId) return res.status(401).json({ error: 'Authentication required' });

      const auditId = String(req.body?.auditId || '').trim();
      const targetUrl = String(req.body?.url || '').trim();
      const kindRaw = String(req.body?.kind || '').trim().toLowerCase();
      const brandTerm = String(req.body?.brandTerm || '').trim();
      const explicitIdempotencyKey = String(req.body?.idempotencyKey || req.headers['x-idempotency-key'] || '').trim();
      const file = req.file;

      if (!auditId) return res.status(400).json({ error: 'auditId is required' });
      if (!targetUrl) return res.status(400).json({ error: 'url is required' });
      if (!file?.buffer) {
        return res.status(400).json({ error: 'file is required (multipart field name: file)' });
      }

      const accessibleAudit = await loadAccessibleAudit(auditId, userId);
      if (!accessibleAudit) {
        return res.status(403).json({ error: 'You do not have access to this audit run' });
      }

      const inferredKind: MultimodalInputKind =
        kindRaw === 'pdf' || file.mimetype === 'application/pdf'
          ? 'pdf'
          : kindRaw === 'image'
            ? 'image'
            : 'screenshot';

      const estimatedCredits = await estimateEvidenceCreditsForUpload({
        kind: inferredKind,
        fileBuffer: file.buffer,
      });
      if (inferredKind === 'pdf') {
        const pdfPageCap = maxPdfPagesForTier(String((req as any).user?.tier || 'observer'));
        if (estimatedCredits.units > pdfPageCap) {
          return res.status(403).json({
            error: `PDF exceeds page cap for current tier (${pdfPageCap} pages max).`,
            code: 'PDF_PAGE_CAP_EXCEEDED',
            maxPages: pdfPageCap,
            requestedPages: estimatedCredits.units,
          });
        }
      }

      const requestFingerprint = explicitIdempotencyKey || createHash('sha256')
        .update(file.buffer)
        .update(`:${targetUrl}:${inferredKind}:${file.originalname || 'upload'}`)
        .digest('hex');
      reservationKey = `evidence:${auditId}:${requestFingerprint}`;

      workspaceId = String((accessibleAudit as any)?.workspace_id || '').trim() || null;
      if (!workspaceId) workspaceId = await getDefaultWorkspaceIdForUser(userId);

      await reserveEvidenceCredits({
        workspaceId,
        userId,
        auditId,
        meter: estimatedCredits.meter,
        quantity: estimatedCredits.units,
        multiplier: estimatedCredits.multiplier,
        finalCost: estimatedCredits.total,
        reservationKey,
        idempotencyKey: `${reservationKey}:reserve`,
      });
      reserved = true;

      const result = await ingestMultimodalEvidence({
        userId,
        auditId,
        targetUrl,
        kind: inferredKind,
        fileName: file.originalname || 'upload',
        mimeType: file.mimetype || 'application/octet-stream',
        fileBuffer: file.buffer,
        brandTerm: brandTerm || undefined,
        creditReservationKey: reservationKey,
      });

      const chargeResult = await commitEvidenceCreditReservation({
        workspaceId,
        userId,
        auditId,
        evidenceEntryId: result.evidenceEntryId,
        reservationKey,
        idempotencyKey: `${reservationKey}:commit`,
      });
      committed = true;
      const entitlements = chargeResult.entitlements;

      return res.json({
        success: true,
        auditId,
        source_type: result.evidenceSourceType,
        queue_job_id: result.queueJobId,
        evidence_entry_id: result.evidenceEntryId,
        extracted_text_length: result.extractedTextLength,
        provenance: {
          audit_id: auditId,
          evidence_credit_reservation_key: reservationKey,
          evidence_credit_commit_id: chargeResult.commitEntry.id,
          generated_from: {
            evidence_entry_id: result.evidenceEntryId,
            credit_ledger_event_id: chargeResult.commitEntry.id,
          },
        },
        plan: {
          audits: {
            used: entitlements.usedAudits,
            limit: entitlements.auditLimit,
            remaining: entitlements.remainingAudits,
          },
          evidence_credits: {
            used: entitlements.usedEvidenceCredits,
            limit: entitlements.evidenceCreditLimit,
            remaining: entitlements.remainingEvidenceCredits,
            usage_breakdown: entitlements.evidenceUsageBreakdown,
          },
        },
        evidence_credits: {
          meter: result.evidenceCredits.meter,
          units: result.evidenceCredits.units,
          multiplier: result.evidenceCredits.multiplier,
          consumed: result.evidenceCredits.total,
          remaining: entitlements.remainingEvidenceCredits,
          limit: entitlements.evidenceCreditLimit,
          used: entitlements.usedEvidenceCredits,
        },
        mention: result.mention,
      });
    } catch (err: any) {
      if (reserved && workspaceId && reservationKey) {
        try {
          await releaseEvidenceCreditReservation({
            workspaceId,
            userId: String((req as any).user?.id || '').trim(),
            auditId: String(req.body?.auditId || '').trim() || null,
            reservationKey,
            idempotencyKey: committed ? `${reservationKey}:refund` : `${reservationKey}:release`,
            eventType: committed ? 'REFUND' : 'RELEASE',
          });
        } catch (releaseErr: any) {
          console.error('[cite-ledger] multimodal credit rollback failed:', releaseErr?.message || releaseErr);
        }
      }
      console.error('[cite-ledger] multimodal ingest failed:', err?.message || err);
      const message = String(err?.message || 'Failed to ingest multimodal evidence');
      const statusFromError = Number(err?.status || err?.statusCode || 0);
      const isClientError =
        /required|invalid|not allowed|unable to extract|quota|credit/i.test(message);
      const status = Number.isFinite(statusFromError) && statusFromError >= 400 && statusFromError < 600
        ? statusFromError
        : isClientError
          ? 400
          : 500;
      return res.status(status).json({ error: message });
    }
  },
);

export default citeLedgerRoutes;

