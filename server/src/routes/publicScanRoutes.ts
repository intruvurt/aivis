/**
 * publicScanRoutes.ts, anonymous "first audit, no account" flow.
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
import { enqueueAuditJob, getAuditJob, recoverStuckAuditJobs } from '../infra/queues/auditQueue.js';
import { getPool } from '../services/postgresql.js';
import {
  ensureGuestContext,
  consumeGuestQuota,
  refundGuestQuota,
  mintGuestScanToken,
  verifyGuestScanToken,
} from '../services/guestScanService.js';
import { sendPublicScanReportEmail } from '../services/emailService.js';

const router = Router();
const STALE_RUNNING_RECOVERY_MS = Math.max(
  30_000,
  Number(process.env.PUBLIC_SCAN_STALE_RUNNING_MS || 75_000),
);

function clientIp(req: Request): string {
  // req.ip is set by Express trust proxy using the rightmost non-trusted entry in
  // X-Forwarded-For, which Railway injects. Prefer it over the raw header so a
  // caller can't spoof their IP by prepending values to XFF.
  return req.ip || req.socket?.remoteAddress || '';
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

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return await Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

router.post('/scan', async (req: Request, res: Response) => {
  try {
    const url = normalizeUrl((req.body as { url?: string })?.url || '');
    if (!url) {
      return res.status(400).json({ error: 'Enter a valid website URL (e.g. yoursite.com).', code: 'INVALID_URL' });
    }

    const ip = clientIp(req);
    const [quota, guest] = await Promise.all([
      withTimeout(consumeGuestQuota(ip), 2500, 'guest quota check'),
      withTimeout(ensureGuestContext(), 5000, 'guest bootstrap'),
    ]);
    if (!quota.allowed) {
      return res.status(429).json({
        error: "You've used your free audit. Create a free account to run more, no card required.",
        code: 'GUEST_LIMIT_REACHED',
        resetSeconds: quota.resetSeconds,
        signupUrl: '/auth?mode=signup',
      });
    }

    const sessionId = await withTimeout(enqueueAuditJob({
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
    }), 5000, 'audit queue enqueue');

    const token = mintGuestScanToken(sessionId);
    return res.status(202).json({
      sessionId,
      token,
      pollUrl: `/api/public/scan/${encodeURIComponent(sessionId)}`,
      remainingFreeScans: Math.max(0, quota.limit - quota.used),
    });
  } catch (err: any) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[public-scan] enqueue failed:', message);
    return res.status(503).json({
      error: 'The free audit service is temporarily unavailable. Please try again in a moment.',
      code: 'GUEST_SCAN_UNAVAILABLE',
    });
  }
});

router.get('/scan/:sessionId', async (req: Request, res: Response) => {
  // Prevent Cloudflare + browser caching of polling responses — each poll must fetch fresh data
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');

  const sessionId = String(req.params.sessionId || '');
  const token = String(req.query.t || req.query.token || '');
  if (!verifyGuestScanToken(token, sessionId)) {
    return res.status(401).json({ error: 'Invalid or expired scan token.', code: 'GUEST_TOKEN_INVALID' });
  }

  const job = await getAuditJob(sessionId).catch(() => null);
  if (!job) {
    return res.status(404).json({ error: 'Scan not found or expired.', code: 'GUEST_SCAN_NOT_FOUND' });
  }

  if (job.state === 'failed' || job.state === 'dead') {
    // Give the visitor their free-scan slot back, a worker failure shouldn't
    // count against the quota. Idempotent per scan, fire-and-forget.
    void refundGuestQuota(clientIp(req), sessionId);
    return res.json({ state: 'failed', progress: job.progress ?? 0, stage: job.stage || 'failed', error: job.error || 'Audit failed' });
  }

  if (job.state === 'completed') {
    const result = job.result as { analysis_result?: unknown; audit_id?: string; slug?: string; share_message?: string } | undefined;
    const payload = (result?.analysis_result ?? result) ?? null;

    // A completed job without a real score (e.g. a duplicate-execution marker)
    // must not be shown as a 0/100 audit. Report it as a failure instead and
    // give the visitor their free scan back.
    const visibilityScore = (payload as { visibility_score?: unknown } | null)?.visibility_score;
    if (typeof visibilityScore !== 'number' || !Number.isFinite(visibilityScore)) {
      void refundGuestQuota(clientIp(req), sessionId);
      return res.json({
        state: 'failed',
        progress: 100,
        stage: 'failed',
        error: 'The audit finished without a score. Please run it again.',
      });
    }

    // Include slug and message if available
    const response: any = {
      state: 'completed',
      progress: 100,
      stage: 'completed',
      result: payload,
    };

    if (result?.slug) {
      response.slug = result.slug;
    }
    if (result?.share_message) {
      response.share_message = result.share_message;
    }

    return res.json(response);
  }

  // Stale-running fallback: if queue state appears stuck, opportunistically
  // recover stale locks and read authoritative audit state from Postgres.
  if (job.state === 'running') {
    const updatedAtMs = Date.parse(String(job.updatedAt || ''));
    const stale = Number.isFinite(updatedAtMs) && Date.now() - updatedAtMs > STALE_RUNNING_RECOVERY_MS;
    if (stale) {
      void recoverStuckAuditJobs().catch(() => undefined);
      try {
        const { rows } = await getPool().query<{
          status: string | null;
          visibility_score: number | null;
          result: Record<string, unknown> | null;
        }>(
          `SELECT status, visibility_score, result
             FROM audits
            WHERE id = $1
            LIMIT 1`,
          [sessionId],
        );
        const row = rows[0];
        const dbStatus = String(row?.status || '').toLowerCase();
        if (dbStatus === 'completed' && row?.result) {
          const payload = row.result;
          return res.json({
            state: 'completed',
            progress: 100,
            stage: 'completed',
            result: payload,
          });
        }
        if (dbStatus === 'failed' || dbStatus === 'error') {
          return res.json({
            state: 'failed',
            progress: Number(job.progress ?? 0),
            stage: 'failed',
            error: 'Scan failed during processing. Please retry.',
          });
        }
      } catch {
        // fall through to queue-backed running response
      }
    }
  }

  return res.json({
    state: job.state,
    progress: job.progress ?? 0,
    stage: job.stage || 'queued',
    hints: Array.isArray(job.hints) ? job.hints : [],
  });
});

/**
 * POST /api/public/scan/email-report
 *
 * Anonymous email capture: receives an email + the scan result, sends a
 * single report email and stores the lead for re-engagement drip.
 * Rate-limited at the IP level by the global apiProtection layer.
 */
router.post('/scan/email-report', async (req: Request, res: Response) => {
  const { email, url, score } = req.body as { email?: string; url?: string; score?: number };
  const emailAddr = String(email || '').trim().toLowerCase();
  const scanUrl = String(url || '').trim();
  const scoreNum = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));

  if (!emailAddr || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailAddr)) {
    return res.status(400).json({ error: 'Valid email address is required.' });
  }

  try {
    await sendPublicScanReportEmail({ email: emailAddr, url: scanUrl, score: scoreNum });
    return res.json({ ok: true });
  } catch (err: any) {
    // Non-fatal — log but don't surface internal errors to anonymous callers
    console.error('[public-scan/email-report] Failed:', err?.message || err);
    return res.json({ ok: true }); // respond ok so the UI shows success (email may arrive later)
  }
});

/**
 * GET /api/public/share/:token
 *
 * Read-only viewer payload for a workspace share link (created by team
 * managers in /api/team/:workspaceId/share-links). Unknown, revoked, and
 * expired tokens are indistinguishable (single 404) by design.
 */
router.get('/share/:token', async (req: Request, res: Response) => {
  try {
    const { resolveShareLink } = await import('../services/teamFeaturesService.js');
    const payload = await resolveShareLink(String(req.params.token || ''));
    if (!payload) {
      return res.status(404).json({ error: 'Share link not found or no longer active.', code: 'SHARE_LINK_INVALID' });
    }
    return res.json({ success: true, data: payload });
  } catch (err: any) {
    console.error('[public-share] resolve failed:', err?.message || err);
    return res.status(500).json({ error: 'Could not load shared report.', code: 'SHARE_RESOLVE_FAILED' });
  }
});

export default router;
