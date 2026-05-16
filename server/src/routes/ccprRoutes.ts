/**
 * CCPR Routes — Citation Control Plane Runtime API
 *
 * Routes:
 *   GET  /api/ccpr/domains              — all domain states for authenticated user
 *   GET  /api/ccpr/:domainId/state      — single domain state
 *   POST /api/ccpr/:domainId/enable     — enable continuous monitoring
 *   POST /api/ccpr/:domainId/disable    — disable continuous monitoring
 *   GET  /api/ccpr/:domainId/stream     — SSE live tick feed (EventSource-compatible)
 *   GET  /api/ccpr/:domainId/events     — recent event log (last 50)
 *   POST /api/ccpr/webhook/github       — GitHub PR merge webhook (HMAC-verified)
 */

import { Router, Request, Response } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { resolveTenantContext } from '../middleware/tenantContext.js';
import { emitTenantUsage } from '../services/tenantContext.js';
import { addClient } from '../services/sseHub.js';
import {
  getDomainState,
  getAllDomainStatesForUser,
  enableContinuousMonitoring,
  disableContinuousMonitoring,
  getRecentCCPREvents,
  publishCCPREvent,
  verifyGitHubWebhookSignature,
} from '../services/citationControlPlane.js';

const router = Router();

// Shared auth + tenant middleware for all protected routes
const withTenant = [authRequired, resolveTenantContext];

// ─── All routes behind JWT auth + tenant context (except webhook) ──────────────────

// Domain list — all states for the authenticated user
router.get('/domains', ...withTenant, async (req: Request, res: Response): Promise<void> => {
  const userId = req.userId!;
  try {
    const states = await getAllDomainStatesForUser(userId);
    res.json({ ok: true, states });
  } catch (err: unknown) {
    console.error('[CCPR] GET /domains error:', (err as Error).message);
    res.status(500).json({ ok: false, error: 'Failed to load domain states' });
  }
});

// Single domain state
router.get('/:domainId/state', ...withTenant, async (req: Request, res: Response): Promise<void> => {
  const userId = req.userId!;
  const domainId = String(req.params.domainId);
  try {
    const state = await getDomainState(domainId, userId);
    if (!state) {
      res.json({ ok: true, state: null, message: 'No state recorded for this domain yet' });
      return;
    }
    res.json({ ok: true, state });
  } catch (err: unknown) {
    console.error('[CCPR] GET /:domainId/state error:', (err as Error).message);
    res.status(500).json({ ok: false, error: 'Failed to load domain state' });
  }
});

// Enable continuous monitoring
router.post('/:domainId/enable', ...withTenant, async (req: Request, res: Response): Promise<void> => {
  const userId = req.userId!;
  const tenantId = req.tenantId ?? userId;
  const domainId = String(req.params.domainId);
  try {
    await enableContinuousMonitoring(domainId, userId, tenantId);
    if (req.runtimeCtx) {
      emitTenantUsage(req.runtimeCtx, 'CONTINUOUS_MODE_ENABLED');
    }
    res.json({ ok: true, message: 'Continuous monitoring enabled', domainId });
  } catch (err: unknown) {
    console.error('[CCPR] POST /:domainId/enable error:', (err as Error).message);
    res.status(500).json({ ok: false, error: 'Failed to enable continuous monitoring' });
  }
});

// Disable continuous monitoring
router.post('/:domainId/disable', ...withTenant, async (req: Request, res: Response): Promise<void> => {
  const userId = req.userId!;
  const tenantId = req.tenantId ?? userId;
  const domainId = String(req.params.domainId);
  try {
    await disableContinuousMonitoring(domainId, userId, tenantId);
    if (req.runtimeCtx) {
      emitTenantUsage(req.runtimeCtx, 'CONTINUOUS_MODE_DISABLED');
    }
    res.json({ ok: true, message: 'Continuous monitoring disabled', domainId });
  } catch (err: unknown) {
    console.error('[CCPR] POST /:domainId/disable error:', (err as Error).message);
    res.status(500).json({ ok: false, error: 'Failed to disable continuous monitoring' });
  }
});

// Recent event log
router.get('/:domainId/events', ...withTenant, async (req: Request, res: Response): Promise<void> => {
  const userId = req.userId!;
  const domainId = String(req.params.domainId);
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? '50'), 10)));
  try {
    const events = await getRecentCCPREvents(domainId, userId, limit);
    res.json({ ok: true, events });
  } catch (err: unknown) {
    console.error('[CCPR] GET /:domainId/events error:', (err as Error).message);
    res.status(500).json({ ok: false, error: 'Failed to load events' });
  }
});

// ─── SSE live tick feed ───────────────────────────────────────────────────────

router.get('/:domainId/stream', ...withTenant, (req: Request, res: Response): void => {
  const userId = req.userId!;
  const tenantId = req.tenantId ?? userId;
  const domainId = String(req.params.domainId);

  // SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  // Register with sseHub — heartbeat is maintained by the hub's 25s timer.
  // handleEvent() already calls pushToUser(userId, 'ccpr:tick', tick) so every
  // CCPR event for this user lands on this SSE connection automatically.
  const removeClient = addClient(userId, res);

  // Send initial connection confirmation including tenant context
  const connectMsg = JSON.stringify({ type: 'CONNECTED', domainId, tenantId, ts: new Date().toISOString() });
  res.write(`data: ${connectMsg}\n\n`);

  req.on('close', () => {
    removeClient();
  });
});

// ─── GitHub webhook ───────────────────────────────────────────────────────────

// Raw body is needed for HMAC verification
router.post(
  '/webhook/github',
  // Express 5 passes raw body if you call express.raw() upstream;
  // if that middleware is absent we fall back to the parsed body string.
  async (req: Request, res: Response): Promise<void> => {
    // Grab raw body (may be Buffer when express.raw() is configured, or string)
    const rawBody: Buffer | string = (req as Request & { rawBody?: Buffer }).rawBody ?? JSON.stringify(req.body ?? {});
    const signature = req.headers['x-hub-signature-256'] as string | undefined;

    if (!verifyGitHubWebhookSignature(rawBody, signature)) {
      res.status(401).json({ ok: false, error: 'Invalid webhook signature' });
      return;
    }

    const event = req.headers['x-github-event'] as string | undefined;
    const body = typeof req.body === 'object' ? req.body : {};

    // Only process PR close events where merged = true
    if (event === 'pull_request' && body?.action === 'closed' && body?.pull_request?.merged === true) {
      const pr = body.pull_request as Record<string, unknown>;
      const repoFullName = String((body.repository as Record<string, unknown>)?.full_name ?? '');

      // Extract AiVIS Cite Ledger job ID from PR body / branch name if present
      const prBody = String(pr.body ?? '');
      const branch = String((pr.head as Record<string, unknown>)?.ref ?? '');

      // Pattern: aivis-fix/<jobId> or aivis/fix/<jobId>
      const jobIdMatch = branch.match(/aivis[-/]fix[-/]([a-zA-Z0-9_-]+)/i)
        ?? prBody.match(/aivis-job-id:\s*([a-zA-Z0-9_-]+)/i);

      const jobId = jobIdMatch?.[1] ?? null;
      const prNumber = Number(pr.number ?? 0);
      const prUrl = String(pr.html_url ?? '');

      // domainId is embedded in branch or labels; fall back to repo name
      const domainMatch = branch.match(/aivis[-/]fix[-/][^/]+[-/](.+)/i);
      const domainId = domainMatch?.[1] ?? repoFullName;

      // userId must come from the PR body meta comment (format: <!-- aivis-user-id: <id> -->)
      const userIdMatch = prBody.match(/<!--\s*aivis-user-id:\s*([a-zA-Z0-9_-]+)\s*-->/i);
      const userId = userIdMatch?.[1] ?? 'unknown';

      publishCCPREvent('PR_MERGED', domainId, userId, {
        prNumber,
        prUrl,
        jobId,
        repoFullName,
        mergedAt: pr.merged_at ?? new Date().toISOString(),
      });

      console.log(`[CCPR] PR_MERGED event published — PR #${prNumber} (${repoFullName})`);
    }

    res.json({ ok: true });
  }
);

export default router;

