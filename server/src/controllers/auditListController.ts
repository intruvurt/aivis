import type { Request, Response } from "express";
import { TIER_LIMITS } from "@aivis/shared-types";
import { enqueueAuditJob, getAuditJob } from "../infra/queues/auditQueue.js";
import { normalizeAndResolvePublicHttpUrl } from "../lib/urlSafety.js";
import {
  enforceAuditQuotaOrThrow,
  getAuditAllowance,
} from "../services/quotaEnforcement.js";
import { getQueueObservabilitySnapshot } from "../services/queueObservability.js";
import { resolveCrawlEntitlement } from "../services/siteCrawl/siteCrawlPolicy.js";
import {
  estimateAuditListCost,
  MAX_AUDIT_LIST_URLS,
  parseUrlList,
} from "../services/siteCrawl/auditListPolicy.js";
import {
  countRunningAuditLists,
  createAuditList,
  getAuditList,
  getAuditListItems,
  listAuditLists,
} from "../services/siteCrawl/auditListDb.js";
import {
  cancelAuditList,
  resumeAuditLists,
  runAuditList,
  type AuditListDeps,
} from "../services/siteCrawl/auditListWorker.js";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEARTBEAT_WINDOW_MS = Math.max(
  15_000,
  Number(process.env.AUDIT_WORKER_HEARTBEAT_WINDOW_MS || 90_000),
);

function workspaceIdOf(req: Request): string | null {
  const id = String((req as any).workspace?.id || "").trim();
  return UUID_RE.test(id) ? id : null;
}

function auditWorkersHealthy(): boolean {
  if (process.env.NODE_ENV === "test") return true;
  const nowMs = Date.now();
  return getQueueObservabilitySnapshot().queues.some((q: any) => {
    if (q.queueName !== "audit-queue") return false;
    const beat = Date.parse(String(q.heartbeatAt || ""));
    return Number.isFinite(beat) && nowMs - beat <= HEARTBEAT_WINDOW_MS;
  });
}

export const defaultAuditListDeps: AuditListDeps = {
  async validate(url) {
    const out = await normalizeAndResolvePublicHttpUrl(url, {
      allowPrivate: false,
    });
    return out.ok
      ? { valid: true, url: out.url }
      : { valid: false, error: out.error };
  },
  async charge({ userId, traceId, tier }) {
    const r = await enforceAuditQuotaOrThrow({
      userId,
      traceId,
      tierHint: tier,
      actionLabel: "audit_list_item",
    });
    return { viaPackCredits: r.viaPackCredits };
  },
  async enqueue({ url, list, itemId }) {
    const tier = String(list.tier || "observer").toLowerCase();
    return enqueueAuditJob({
      url,
      userId: list.user_id,
      workspaceId: list.workspace_id,
      priority: "normal",
      tier,
      pagesPerScan:
        (TIER_LIMITS as any)[tier]?.pagesPerScan ??
        TIER_LIMITS.observer.pagesPerScan,
      traceId: `auditlist:${itemId}`,
      idempotencyKey: `auditlist:${itemId}`,
      quotaSource: "atomic-check",
      quotaVerifiedAt: new Date().toISOString(),
    });
  },
  async getJob(jobId) {
    const job = await getAuditJob(jobId);
    return job ? { state: job.state, error: job.error } : null;
  },
};

function readListInput(body: any): unknown {
  if (Array.isArray(body?.urls)) return body.urls;
  return body?.text ?? body?.urls ?? "";
}

async function gate(
  req: Request,
  res: Response,
): Promise<{ workspaceId: string; userId: string; tier: string } | null> {
  const workspaceId = workspaceIdOf(req);
  if (!workspaceId) {
    res
      .status(403)
      .json({ success: false, error: "Workspace context required" });
    return null;
  }
  const user = req.user as any;
  const ent = resolveCrawlEntitlement(user, new Date());
  if (!ent.allowed) {
    res
      .status(403)
      .json({
        success: false,
        code: ent.code,
        error: ent.error,
        required_tier: "alignment",
      });
    return null;
  }
  return {
    workspaceId,
    userId: String(user.id),
    tier: String(user.tier || ent.tier),
  };
}

/** POST /api/site-crawl/audit-lists/estimate — what a list will cost before anything runs. */
export async function estimateAuditList(
  req: Request,
  res: Response,
): Promise<Response | void> {
  const ok = await gate(req, res);
  if (!ok) return;
  const parsed = parseUrlList(readListInput(req.body));
  const allowance = await getAuditAllowance(ok.userId);
  const cost = estimateAuditListCost(parsed.urls.length, allowance);
  return res.json({
    success: true,
    max_urls: MAX_AUDIT_LIST_URLS,
    urls: parsed.urls,
    invalid: parsed.invalid,
    duplicates: parsed.duplicates,
    over_limit: parsed.overLimit,
    cost,
    running_lists: await countRunningAuditLists(ok.workspaceId),
  });
}

/** POST /api/site-crawl/audit-lists — start, once the person has agreed to the count shown. */
export async function startAuditList(
  req: Request,
  res: Response,
): Promise<Response | void> {
  const ok = await gate(req, res);
  if (!ok) return;
  const parsed = parseUrlList(readListInput(req.body));
  if (!parsed.urls.length) {
    return res
      .status(400)
      .json({
        success: false,
        code: "NO_URLS",
        error: "Add at least one web address.",
      });
  }
  if (Number(req.body?.confirmCount) !== parsed.urls.length) {
    return res.status(409).json({
      success: false,
      code: "CONFIRM_COST",
      error: "Check the cost for this list and confirm it before starting.",
      count: parsed.urls.length,
    });
  }
  const cost = estimateAuditListCost(
    parsed.urls.length,
    await getAuditAllowance(ok.userId),
  );
  if (cost.notCovered > 0) {
    return res.status(402).json({
      success: false,
      code: "NOT_ENOUGH_AUDITS",
      error: `You have audits for ${cost.fromMonthly + cost.fromPackCredits} of these ${cost.count} pages. Shorten the list or add pack credits.`,
      cost,
    });
  }
  if ((await countRunningAuditLists(ok.workspaceId)) > 0) {
    return res.status(409).json({
      success: false,
      code: "AUDIT_LIST_RUNNING",
      error:
        "A list is already being audited in this workspace. Wait for it to finish or stop it first.",
    });
  }
  if (!auditWorkersHealthy()) {
    return res.status(503).json({
      success: false,
      code: "AUDIT_WORKER_UNAVAILABLE",
      error: "Audits can't start right now. Try again in a few minutes.",
    });
  }
  const name =
    typeof req.body?.name === "string"
      ? req.body.name.trim().slice(0, 120) || null
      : null;
  const list = await createAuditList({
    workspaceId: ok.workspaceId,
    userId: ok.userId,
    name,
    tier: ok.tier,
    urls: parsed.urls,
  });
  void runAuditList(list.id, defaultAuditListDeps);
  return res.status(202).json({ success: true, data: list, cost });
}

/** GET /api/site-crawl/audit-lists */
export async function listAuditListsHandler(
  req: Request,
  res: Response,
): Promise<Response> {
  const workspaceId = workspaceIdOf(req);
  if (!workspaceId)
    return res
      .status(403)
      .json({ success: false, error: "Workspace context required" });
  return res.json({
    success: true,
    data: await listAuditLists(workspaceId, Number(req.query.limit) || 20),
  });
}

/** GET /api/site-crawl/audit-lists/:listId */
export async function getAuditListHandler(
  req: Request,
  res: Response,
): Promise<Response> {
  const workspaceId = workspaceIdOf(req);
  const listId = String(req.params.listId || "");
  if (!workspaceId || !UUID_RE.test(listId))
    return res.status(404).json({ success: false, error: "List not found" });
  const list = await getAuditList(listId, workspaceId);
  if (!list)
    return res.status(404).json({ success: false, error: "List not found" });
  const items = await getAuditListItems(listId);
  const counts = items.reduce<Record<string, number>>((acc, i) => {
    acc[i.status] = (acc[i.status] || 0) + 1;
    return acc;
  }, {});
  return res.json({ success: true, data: { ...list, counts, items } });
}

/** POST /api/site-crawl/audit-lists/:listId/cancel — pages not yet started are not charged. */
export async function cancelAuditListHandler(
  req: Request,
  res: Response,
): Promise<Response> {
  const workspaceId = workspaceIdOf(req);
  const listId = String(req.params.listId || "");
  if (!workspaceId || !UUID_RE.test(listId))
    return res.status(404).json({ success: false, error: "List not found" });
  const list = await getAuditList(listId, workspaceId);
  if (!list)
    return res.status(404).json({ success: false, error: "List not found" });
  if (list.status === "running") await cancelAuditList(listId);
  return res.json({ success: true });
}

export async function resumeInterruptedAuditLists(): Promise<number> {
  return resumeAuditLists(defaultAuditListDeps);
}
