import { Router, type Request, type Response } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { meetsMinimumTier } from '../../../shared/types.js';
import type { CanonicalTier, LegacyTier } from '../../../shared/types.js';
import {
  buildOutreachPreview,
  buildTamOutreachDraft,
  buildViralReportSnippet,
  getDailyGrowthDigest,
  getGrowthRevenueSummary,
  getTamOpportunitiesForUser,
  recordGrowthWorkflowEvent,
  redeemReferralBonus,
  runAutoLeadEngine,
} from '../services/growthEngineService.js';
import type { GrowthWorkflowEventType } from '../services/growthEngineService.js';

const router = Router();
router.use(authRequired);

function requireGrowthTier(req: Request, res: Response): boolean {
  const userTier = ((req as any).user?.tier || 'observer') as CanonicalTier | LegacyTier;
  if (!meetsMinimumTier(userTier, 'alignment')) {
    res.status(403).json({
      success: false,
      error: 'Growth engine automation requires Alignment or higher.',
      requiredTier: 'alignment',
    });
    return false;
  }
  return true;
}

const ALLOWED_WORKFLOW_EVENTS = new Set<GrowthWorkflowEventType>([
  'page_land',
  'audit_start',
  'audit_complete',
  'finding_viewed',
  'upgrade_prompt_seen',
  'upgrade_clicked',
  'upgrade_converted',
  'scorefix_viewed',
  'scorefix_purchased',
  'tier_changed',
  'portfolio_project_created',
  'portfolio_task_created',
  'portfolio_daily_run',
  'pipeline_fix_executed',
  'pipeline_status_viewed',
]);

router.post('/lead-engine/run', async (req: Request, res: Response) => {
  if (!requireGrowthTier(req, res)) return;
  const userId = String((req as any).user?.id || '').trim();
  const targets = Array.isArray(req.body?.targets) ? req.body.targets : [];
  if (!targets.length) return res.status(400).json({ success: false, error: 'targets array is required' });

  const normalized = targets
    .map((t: any) => ({
      domain: String(t?.domain || '').trim(),
      source: (['saas_directory', 'local_business', 'startup_list', 'manual'].includes(String(t?.source || 'manual'))
        ? String(t?.source || 'manual')
        : 'manual') as 'saas_directory' | 'local_business' | 'startup_list' | 'manual',
    }))
    .filter((t: any) => !!t.domain);

  const result = await runAutoLeadEngine(userId, normalized);
  return res.json({ success: true, ...result });
});

router.post('/outreach/preview', async (req: Request, res: Response) => {
  if (!requireGrowthTier(req, res)) return;
  const domain = String(req.body?.domain || '').trim();
  const reportUrl = String(req.body?.reportUrl || '').trim();
  if (!domain || !reportUrl) return res.status(400).json({ success: false, error: 'domain and reportUrl are required' });

  const message = await buildOutreachPreview(domain, reportUrl);
  return res.json({ success: true, message });
});

router.get('/digest/daily', async (req: Request, res: Response) => {
  if (!requireGrowthTier(req, res)) return;
  const limit = Number(req.query.limit || 10);
  const digest = await getDailyGrowthDigest(limit);
  return res.json({ success: true, ...digest });
});

router.post('/referrals/redeem', async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '').trim();
  const referralCode = String(req.body?.referralCode || '').trim();
  const convertedUserId = String(req.body?.convertedUserId || '').trim();

  if (!referralCode || !convertedUserId) {
    return res.status(400).json({ success: false, error: 'referralCode and convertedUserId are required' });
  }

  const result = await redeemReferralBonus({ userId, referralCode, convertedUserId });
  return res.json({ success: true, ...result });
});

router.post('/viral/snippet', async (req: Request, res: Response) => {
  if (!requireGrowthTier(req, res)) return;
  const domain = String(req.body?.domain || '').trim();
  const score = Number(req.body?.score || 0);
  const competitorScore = Number(req.body?.competitorScore || 0);
  if (!domain) return res.status(400).json({ success: false, error: 'domain is required' });

  return res.json({
    success: true,
    snippet: buildViralReportSnippet({ domain, score, competitorScore }),
  });
});

router.post('/tam/opportunities', async (req: Request, res: Response) => {
  if (!requireGrowthTier(req, res)) return;
  const userId = String((req as any).user?.id || '').trim();
  const brand = String(req.body?.brand || '').trim();
  const domain = String(req.body?.domain || '').trim();
  if (!brand || !domain) {
    return res.status(400).json({ success: false, error: 'brand and domain are required' });
  }

  const opportunities = await getTamOpportunitiesForUser({
    userId,
    brand,
    domain,
    lookbackDays: Number(req.body?.lookbackDays || 21),
    limit: Number(req.body?.limit || 20),
  });

  return res.json({ success: true, count: opportunities.length, opportunities });
});

router.post('/tam/outreach-draft', async (req: Request, res: Response) => {
  if (!requireGrowthTier(req, res)) return;
  const brand = String(req.body?.brand || '').trim();
  const domain = String(req.body?.domain || '').trim();
  const opportunity = req.body?.opportunity;
  if (!brand || !domain || !opportunity || typeof opportunity !== 'object') {
    return res.status(400).json({ success: false, error: 'brand, domain, and opportunity are required' });
  }

  const draft = buildTamOutreachDraft({
    brand,
    domain,
    opportunity: {
      source: String(opportunity.source || 'unknown'),
      url: String(opportunity.url || ''),
      title: String(opportunity.title || ''),
      snippet: String(opportunity.snippet || ''),
      detectedAt: String(opportunity.detectedAt || new Date().toISOString()),
      sentiment: ['positive', 'negative', 'neutral'].includes(String(opportunity.sentiment || 'neutral'))
        ? (String(opportunity.sentiment) as 'positive' | 'negative' | 'neutral')
        : 'neutral',
      intentScore: Number(opportunity.intentScore || 0),
      reasons: Array.isArray(opportunity.reasons) ? opportunity.reasons.map((r: unknown) => String(r)) : [],
      recommendedTier: ['starter', 'alignment', 'signal'].includes(String(opportunity.recommendedTier || 'starter'))
        ? (String(opportunity.recommendedTier) as 'starter' | 'alignment' | 'signal')
        : 'starter',
      ctaUrl: String(opportunity.ctaUrl || '/analyze'),
    },
  });

  return res.json({ success: true, draft });
});

router.post('/brain/events', async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '').trim();
  const workspaceId = String((req as any).workspace?.id || '').trim();
  const eventType = String(req.body?.eventType || '').trim().toLowerCase();
  if (!eventType) {
    return res.status(400).json({ success: false, error: 'eventType is required' });
  }
  if (!ALLOWED_WORKFLOW_EVENTS.has(eventType as GrowthWorkflowEventType)) {
    return res.status(400).json({ success: false, error: 'Unsupported eventType' });
  }

  try {
    await recordGrowthWorkflowEvent({
      userId,
      workspaceId: workspaceId || undefined,
      eventType: eventType as GrowthWorkflowEventType,
      source: String(req.body?.source || 'unknown').trim().toLowerCase() || 'unknown',
      tier: String((req as any).user?.tier || req.body?.tier || 'observer').trim().toLowerCase(),
      value: Number(req.body?.value || 0),
      scanId: req.body?.scanId ? String(req.body.scanId) : undefined,
      sessionId: req.body?.sessionId ? String(req.body.sessionId) : undefined,
      metadata: req.body?.metadata && typeof req.body.metadata === 'object' ? req.body.metadata : {},
    });
  } catch (err: any) {
    console.warn('[Growth Brain] event ingest failed:', err?.message || err);
  }

  return res.status(202).json({ success: true });
});

router.get('/brain/summary', async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '').trim();
  const workspaceId = String((req as any).workspace?.id || '').trim();
  const days = Number(req.query.days || 30);
  try {
    const summary = await getGrowthRevenueSummary(userId, days, workspaceId || undefined);
    return res.json({ success: true, ...summary });
  } catch (err: any) {
    console.warn('[Growth Brain] summary fetch failed:', err?.message || err);
    return res.json({
      success: true,
      windowDays: Math.max(1, Math.min(Number(days || 30), 120)),
      totals: {
        auditStarts: 0,
        auditCompletions: 0,
        upgrades: 0,
        scorefixPurchases: 0,
      },
      bySource: [],
    });
  }
});

export default router;
