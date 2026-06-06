/**
 * Full Domain / Full Website Audit routes.
 *
 *   POST /api/domain-audit         { url, maxPages?, maxDepth? } → { runId }  (kicks off background run)
 *   GET  /api/domain-audit/:id     → DomainAuditRun (status + pages + summary)  (poll)
 *   GET  /api/domain-audit         → recent runs for the user
 *
 * Auth required. Page cap is enforced by tier (Observer = 5).
 */

import { Router } from 'express';
import type { Request, Response } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { getUserEntitlements } from '../services/entitlementGuard.js';
import { normalizePublicHttpUrl } from '../lib/urlSafety.js';
import {
  createDomainAuditRun,
  runDomainAudit,
  getDomainAuditRun,
  listDomainAuditRuns,
  pageCapForTier,
} from '../services/domainAudit/domainAuditService.js';
import { renderDomainReportHtml } from '../services/domainAudit/domainReport.js';

const router = Router();

router.use(authRequired);

router.post('/', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ error: 'Authentication required' });

    const rawUrl = String(req.body?.url || '').trim();
    if (!rawUrl) return res.status(400).json({ error: 'url is required' });
    const normalized = normalizePublicHttpUrl(rawUrl);
    if (!normalized.ok) return res.status(400).json({ error: normalized.error });

    const entitlements = await getUserEntitlements(user);
    const cap = pageCapForTier(String(entitlements.tier));
    const requestedPages = Number(req.body?.maxPages);
    const maxPages = Math.max(1, Math.min(Number.isFinite(requestedPages) ? requestedPages : cap, cap));
    const requestedDepth = Number(req.body?.maxDepth);
    const maxDepth = Math.max(1, Math.min(Number.isFinite(requestedDepth) ? requestedDepth : 2, 3));

    const runId = await createDomainAuditRun({
      userId: user.id,
      workspaceId: (req as any).workspace?.id ?? null,
      rootUrl: normalized.url,
      maxPages,
      maxDepth,
    });

    // Fire-and-forget: the run persists progress to DB; the client polls GET /:id.
    void runDomainAudit(runId, normalized.url, { maxPages, maxDepth }).catch((err) => {
      console.error('[domainAudit] background run failed:', (err as Error)?.message);
    });

    return res.status(202).json({ success: true, runId, maxPages, tier: entitlements.tier, pageCap: cap });
  } catch (err: any) {
    console.error('[domainAudit] create failed:', err?.message);
    return res.status(500).json({ error: 'Failed to start domain audit' });
  }
});

router.get('/:id', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ error: 'Authentication required' });
    const run = await getDomainAuditRun(String(req.params.id), user.id, true);
    if (!run) return res.status(404).json({ error: 'Domain audit not found' });
    return res.json({ success: true, run });
  } catch (err: any) {
    console.error('[domainAudit] get failed:', err?.message);
    return res.status(500).json({ error: 'Failed to load domain audit' });
  }
});

router.get('/:id/report.html', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ error: 'Authentication required' });
    const run = await getDomainAuditRun(String(req.params.id), user.id, true);
    if (!run) return res.status(404).json({ error: 'Domain audit not found' });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `inline; filename="domain-audit-${run.rootHost || 'site'}.html"`);
    return res.status(200).send(renderDomainReportHtml(run));
  } catch (err: any) {
    console.error('[domainAudit] report failed:', err?.message);
    return res.status(500).json({ error: 'Failed to render report' });
  }
});

router.get('/', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    if (!user?.id) return res.status(401).json({ error: 'Authentication required' });
    const runs = await listDomainAuditRuns(user.id, Number(req.query?.limit) || 20);
    return res.json({ success: true, runs });
  } catch (err: any) {
    console.error('[domainAudit] list failed:', err?.message);
    return res.status(500).json({ error: 'Failed to list domain audits' });
  }
});

export default router;
