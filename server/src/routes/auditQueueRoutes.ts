import { Router, Request, Response, NextFunction } from "express";
import { createHash } from 'crypto';
import { authRequired } from "../middleware/authRequired.js";
import { workspaceRequired } from "../middleware/workspaceRequired.js";
import { tieredRateLimit } from "../middleware/tieredRateLimiter.js";
import { enqueueAuditJob, getAuditJob } from "../infra/queues/auditQueue.js";
import { TIER_LIMITS } from "@aivis/shared-types";
import { getOrCreateTraceId } from '../services/controlPlane.js';
import { enforceAuditQuotaOrThrow, QuotaEnforcementError } from '../services/quotaEnforcement.js';
import { auditChargeFor, type AuditCharge } from '../services/auditChargeRefund.js';
import { getQueueObservabilitySnapshot } from '../services/queueObservability.js';
import { queuePriorityForTier } from '../services/policyKernel.js';

const router = Router();

function allowEventSourceQueryAuth(req: Request, _res: Response, next: NextFunction) {
  // EventSource cannot set Authorization headers. The analyze page appends authToken
  // for SSE endpoints; bridge it into the normal auth middleware here.
  const queryAuthToken = typeof req.query.authToken === 'string' ? req.query.authToken.trim() : '';
  if (queryAuthToken && !req.headers.authorization) {
    req.headers.authorization = `Bearer ${queryAuthToken}`;
  }
  next();
}
const AUDIT_WORKER_HEARTBEAT_WINDOW_MS = Math.max(
  15_000,
  Number(process.env.AUDIT_WORKER_HEARTBEAT_WINDOW_MS || 90_000),
);

function hasHealthyAuditQueueWorker(): boolean {
  if (process.env.NODE_ENV === 'test') return true;
  const snapshot = getQueueObservabilitySnapshot();
  const nowMs = Date.now();
  return snapshot.queues.some((queue) => {
    if (queue.queueName !== 'audit-queue') return false;
    const heartbeatMs = Date.parse(String(queue.heartbeatAt || ''));
    return Number.isFinite(heartbeatMs) && nowMs - heartbeatMs <= AUDIT_WORKER_HEARTBEAT_WINDOW_MS;
  });
}

function canonicalizeAuditUrl(input: string): string {
  const raw = String(input || '').trim();
  const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  parsed.hash = '';
  parsed.search = '';
  return parsed.toString();
}

function buildIdempotencyKey(userId: string, url: string): string {
  const canonicalUrl = canonicalizeAuditUrl(url);
  return createHash('sha256').update(`${userId}:${canonicalUrl}`).digest('hex');
}

// Apply rate limiting specifically to the analyze endpoint (5-50 req/min by tier)
router.post(
  "/audit",
  authRequired,
  workspaceRequired,
  tieredRateLimit("analyze"),
  async (req: Request, res: Response) => {
    const traceId = getOrCreateTraceId(req, res);
    const userId = String((req as any).user?.id || "");
    const tier = String((req as any).user?.tier || 'observer').toLowerCase();
    const url = String(req.body?.url || "").trim();
    // Queue priority derived from tier — single source of truth in policyKernel.
    // Numeric 1-2 = high, 3-4 = normal. Re-audits bump one level for paid tiers.
    const tierPriority = queuePriorityForTier(tier);
    const effectivePriority = req.body?.repeatAudit === true
      ? Math.max(1, tierPriority - 1)
      : tierPriority;
    const priority: 'high' | 'normal' = effectivePriority <= 2 ? 'high' : 'normal';
    if (!userId)
      return res.status(401).json({ success: false, error: "Unauthorized" });
    if (!url)
      return res.status(400).json({ success: false, error: "url is required" });

    let charge: AuditCharge;
    try {
      const quota = await enforceAuditQuotaOrThrow({
        userId,
        traceId,
        tierHint: tier,
        actionLabel: 'queue_audit_dispatch',
      });
      charge = auditChargeFor(quota.viaPackCredits);
    } catch (error: unknown) {
      if (error instanceof QuotaEnforcementError) {
        return res.status(403).json({
          success: false,
          error: 'QUOTA_EXCEEDED',
          code: error.code,
          metric: error.metric,
          limit: error.limit,
          used: error.current,
          reset_in_seconds: error.reset_in_seconds,
          plan: error.plan,
          upgrade_url: error.upgrade_url,
          traceId,
        });
      }
      const message = error instanceof Error ? error.message : String(error);
      return res.status(503).json({
        success: false,
        error: 'Quota enforcement unavailable',
        code: 'QUOTA_ENFORCEMENT_FAILED',
        traceId,
        detail: message,
      });
    }

    const idempotencyKey = buildIdempotencyKey(userId, url);
    if (!hasHealthyAuditQueueWorker()) {
      return res.status(503).json({
        success: false,
        error: 'audit_worker_unavailable',
        code: 'AUDIT_WORKER_UNAVAILABLE',
        traceId,
      });
    }

    const job = await enqueueAuditJob({
      url,
      userId,
      workspaceId: (req as any).workspace?.id,
      priority,
      tier,
      pagesPerScan: (TIER_LIMITS as any)[tier]?.pagesPerScan ?? TIER_LIMITS.observer.pagesPerScan,
      traceId,
      idempotencyKey,
      quotaSource: 'atomic-check',
      quotaVerifiedAt: new Date().toISOString(),
      charge,
    });
    return res.status(202).json({
      success: true,
      status: 'queued',
      traceId,
      scanId: traceId,
      jobId: String(job),
      queueName: 'audit-queue',
      quota_warning: res.locals.quotaWarning ?? null,
    });
  },
);

// /instant is an alias for /audit — same handler, same quota/rate-limit chain
router.post(
  "/instant",
  authRequired,
  workspaceRequired,
  tieredRateLimit("analyze"),
  async (req: Request, res: Response) => {
    const traceId = getOrCreateTraceId(req, res);
    const userId = String((req as any).user?.id || "");
    const tier = String((req as any).user?.tier || 'observer').toLowerCase();
    const url = String(req.body?.url || "").trim();
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    if (!url) return res.status(400).json({ success: false, error: "url is required" });

    let charge: AuditCharge;
    try {
      const quota = await enforceAuditQuotaOrThrow({ userId, traceId, tierHint: tier, actionLabel: 'instant_audit_dispatch' });
      charge = auditChargeFor(quota.viaPackCredits);
    } catch (error: unknown) {
      if (error instanceof QuotaEnforcementError) {
        return res.status(403).json({ success: false, error: 'QUOTA_EXCEEDED', code: error.code, metric: error.metric, limit: error.limit, used: error.current, reset_in_seconds: error.reset_in_seconds, plan: error.plan, upgrade_url: error.upgrade_url, traceId });
      }
      const message = error instanceof Error ? error.message : String(error);
      return res.status(503).json({ success: false, error: 'Quota enforcement unavailable', code: 'QUOTA_ENFORCEMENT_FAILED', traceId, detail: message });
    }

    const idempotencyKey = buildIdempotencyKey(userId, url);
    if (!hasHealthyAuditQueueWorker()) {
      return res.status(503).json({ success: false, error: 'audit_worker_unavailable', code: 'AUDIT_WORKER_UNAVAILABLE', traceId });
    }

    const job = await enqueueAuditJob({
      url,
      userId,
      workspaceId: (req as any).workspace?.id,
      priority: 'high',
      tier,
      pagesPerScan: (TIER_LIMITS as any)[tier]?.pagesPerScan ?? TIER_LIMITS.observer.pagesPerScan,
      traceId,
      idempotencyKey,
      quotaSource: 'atomic-check',
      quotaVerifiedAt: new Date().toISOString(),
      charge,
    });
    return res.status(202).json({ success: true, status: 'queued', traceId, scanId: traceId, jobId: String(job), queueName: 'audit-queue', quota_warning: res.locals.quotaWarning ?? null });
  },
);

// CORS preflight
router.options("/audit/progress/:jobId", (req: Request, res: Response) => {
  res.setHeader("Access-Control-Allow-Origin", String(req.headers.origin || "*"));
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Max-Age", "3600");
  res.setHeader("Vary", "Origin");
  res.status(204).end();
});

router.get(
  "/audit/progress/:jobId",
  allowEventSourceQueryAuth,
  authRequired,
  async (req: Request, res: Response) => {
    const actorUserId = String((req as any).user?.id || '');
    const jobId = String(req.params.jobId || "");
    const job = await getAuditJob(jobId);
    if (!job) {
      res.setHeader("Access-Control-Allow-Origin", String(req.headers.origin || "*"));
      return res.status(404).json({ success: false, error: "Job not found" });
    }
    if (!actorUserId || String(job.payload?.userId || '') !== actorUserId) {
      return res.status(403).json({ success: false, error: 'Forbidden' });
    }

    // Set up SSE headers and send response
    const origin = String(req.headers.origin || "*");
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Max-Age": "3600",
      "Vary": "Origin",
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no", /* CRITICAL: Disables Cloudflare buffering */
    };

    res.writeHead(200, headers);

    // SSE lifecycle is fully guarded: a disconnected client must NEVER cause a
    // write-after-end (which previously threw ERR_STREAM_WRITE_AFTER_END as an
    // uncaughtException and took down the entire API process). All teardown
    // routes through stop(); send() is re-entrancy-guarded and re-checks the
    // socket after every await.
    let closed = false;
    let sending = false;

    const stop = () => {
      if (closed) return;
      closed = true;
      clearInterval(tick);
      try {
        if (!res.writableEnded) res.end();
      } catch {
        /* response already torn down, nothing to do */
      }
    };

    const send = async () => {
      // Skip if we're done, the socket is gone, or a prior tick is still in flight.
      if (closed || sending || res.writableEnded || res.destroyed) {
        if (res.writableEnded || res.destroyed) stop();
        return;
      }
      sending = true;
      try {
        const latest = await getAuditJob(jobId);
        // The client may have disconnected during the await, re-check before writing.
        if (closed || res.writableEnded || res.destroyed) {
          stop();
          return;
        }
        if (!latest) return;
        const artifactSummary = {
          cites: Number(latest.artifacts?.evidence?.count || 0),
          events: Array.isArray(latest.artifacts?.artifactEvents) ? latest.artifacts?.artifactEvents.length : 0,
          entities: Array.isArray(latest.artifacts?.structuredData?.schemaTypes)
            ? latest.artifacts?.structuredData?.schemaTypes.length
            : 0,
        };
        const payload = {
          jobId: String(latest.id),
          state: latest.state,
          stage: latest.stage,
          step: latest.stage,
          progress: latest.progress || 0,
          percent: latest.progress || 0,
          failedReason: latest.error || null,
          hints: latest.hints || [],
          artifacts: latest.artifacts || null,
          artifactSummary,
          result: latest.result || null,
        };
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
        if (latest.state === "completed" || latest.state === "failed") {
          stop();
        }
      } catch {
        // A transient DB error or a write that raced a disconnect must never
        // bubble to the process. Tear the stream down cleanly instead.
        stop();
      } finally {
        sending = false;
      }
    };

    const tick = setInterval(() => {
      void send();
    }, 1000);
    void send();

    req.on("close", stop);
    res.on("close", stop);
    res.on("error", stop);
  },
);


router.get(
  "/audit/status/:jobId",
  authRequired,
  async (req: Request, res: Response) => {
    const actorUserId = String((req as any).user?.id || '');
    const jobId = String(req.params.jobId || '');
    const job = await getAuditJob(jobId);
    if (!job) {
      return res.status(404).json({ success: false, error: 'Job not found' });
    }
    if (!actorUserId || String(job.payload?.userId || '') !== actorUserId) {
      return res.status(403).json({ success: false, error: 'Forbidden' });
    }

    const artifactSummary = {
      cites: Number(job.artifacts?.evidence?.count || 0),
      events: Array.isArray(job.artifacts?.artifactEvents) ? job.artifacts?.artifactEvents.length : 0,
      entities: Array.isArray(job.artifacts?.structuredData?.schemaTypes)
        ? job.artifacts?.structuredData?.schemaTypes.length
        : 0,
    };

    return res.json({
      success: true,
      jobId: String(job.id),
      state: job.state,
      stage: job.stage,
      step: job.stage,
      progress: job.progress || 0,
      percent: job.progress || 0,
      failedReason: job.error || null,
      hints: job.hints || [],
      artifacts: job.artifacts || null,
      artifactSummary,
      result: job.result || null,
    });
  },
);

export default router;
