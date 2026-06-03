/**
 * publicScanRoutes.ts , anonymous "first audit, no account" flow.
 *
 *   POST /api/public/scan          { url } → { sessionId, token } (one free audit/IP/day)
 *   GET  /api/public/scan/:id?t=…  → { state, progress, stage, result? }
 *
 * Runs the SAME worker pipeline as authenticated audits (no score drift) under a
 * shared is_test guest identity. Polling is authorized by a short-lived, scan-
 * scoped token, so no account or cookie is needed. When the per-IP free scan is
 * used up, the client gets 429 GUEST_LIMIT_REACHED and prompts sign-up.
 */
import { randomUUID } from 'crypto';
import { Router, type Request, type Response } from 'express';
import { enqueueAuditJob, getAuditJob } from '../infra/queues/auditQueue.js';
import {
  ensureGuestContext,
  consumeGuestQuota,
  mintGuestScanToken,
  verifyGuestScanToken,
} from '../services/guestScanService.js';

const router = Router();

function clientIp(req: Request): string {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xff || req.ip || req.socket?.remoteAddress || '';
}

function normalizeUrl(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (!u.hostname.includes('.')) return null;
    return u.toString();
  } catch {
    return null;
  }
}

router.post('/scan', async (req: Request, res: Response) => {
  try {
    const url = normalizeUrl((req.body as { url?: string })?.url || '');
    if (!url) {
      return res.status(400).json({ error: 'Enter a valid website URL (e.g. yoursite.com).', code: 'INVALID_URL' });
    }

    const ip = clientIp(req);
    const quota = await consumeGuestQuota(ip);
    if (!quota.allowed) {
      return res.status(429).json({
        error: "You've used your free audit. Create a free account to run more , no card required.",
        code: 'GUEST_LIMIT_REACHED',
        resetSeconds: quota.resetSeconds,
        signupUrl: '/auth?mode=signup',
      });
    }

    const guest = await ensureGuestContext();
    const sessionId = await enqueueAuditJob({
      url,
      userId: guest.userId,
      workspaceId: guest.workspaceId,
      tier: 'observer',
      priority: 'normal',
      quotaSource: 'internal-system',
      quotaVerifiedAt: new Date().toISOString(),
      // Unique per request: all guests share one userId, so the default
      // `${userId}:${url}` idempotency key would collide and dedupe concurrent
      // guest scans of the same URL into one job (the 2nd getting a blank result).
      idempotencyKey: `guest:${randomUUID()}`,
    });

    const token = mintGuestScanToken(sessionId);
    return res.status(202).json({
      sessionId,
      token,
      pollUrl: `/api/public/scan/${encodeURIComponent(sessionId)}`,
      remainingFreeScans: Math.max(0, quota.limit - quota.used),
    });
  } catch (err: any) {
    console.error('[public-scan] enqueue failed:', err?.message || err);
    return res.status(500).json({ error: 'Could not start the audit. Please try again.', code: 'GUEST_SCAN_FAILED' });
  }
});

router.get('/scan/:sessionId', async (req: Request, res: Response) => {
  const sessionId = String(req.params.sessionId || '');
  const token = String(req.query.t || req.query.token || '');
  if (!verifyGuestScanToken(token, sessionId)) {
    return res.status(401).json({ error: 'Invalid or expired scan token.', code: 'GUEST_TOKEN_INVALID' });
  }

  const job = await getAuditJob(sessionId).catch(() => null);
  if (!job) {
    return res.status(404).json({ error: 'Scan not found or expired.', code: 'GUEST_SCAN_NOT_FOUND' });
  }

  if (job.state === 'failed') {
    return res.json({ state: 'failed', progress: job.progress ?? 0, stage: job.stage || 'failed', error: job.error || 'Audit failed' });
  }

  if (job.state === 'completed') {
    const result = job.result as { analysis_result?: unknown; audit_id?: string } | undefined;
    return res.json({
      state: 'completed',
      progress: 100,
      stage: 'completed',
      result: (result?.analysis_result ?? result) ?? null,
    });
  }

  return res.json({
    state: job.state,
    progress: job.progress ?? 0,
    stage: job.stage || 'queued',
    hints: Array.isArray(job.hints) ? job.hints : [],
  });
});

export default router;
