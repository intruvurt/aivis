import { Router, type Request, type Response } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { meetsMinimumTier } from '@aivis/shared-types/server';
import type { CanonicalTier, LegacyTier } from '@aivis/shared-types';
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
  TAM_NICHE_CATEGORIES,
  TAM_NICHE_GROUPS,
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
  'tam_scan_started',
  'tam_scan_completed',
  'outreach_generated',
  'signup_completed',
  'login_completed',
  'first_audit',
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
  // TENANT-SCOPED: pass userId so digest is scoped to this user's audits only
  const userId = String((req as any).user?.id || '').trim();
  const limit = Number(req.query.limit || 10);
  const digest = await getDailyGrowthDigest(userId, limit);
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

// GET /api/growth/tam/niche-categories — auth required (inherited), no tier gate (any logged-in user can load the list)
router.get('/tam/niche-categories', (_req: Request, res: Response) => {
  res.json({ success: true, categories: TAM_NICHE_CATEGORIES, groups: TAM_NICHE_GROUPS });
});

router.post('/tam/opportunities', async (req: Request, res: Response) => {
  if (!requireGrowthTier(req, res)) return;
  const userId = String((req as any).user?.id || '').trim();
  const brand = String(req.body?.brand || '').trim();
  const domain = String(req.body?.domain || '').trim();
  if (!brand || !domain) {
    return res.status(400).json({ success: false, error: 'brand and domain are required' });
  }

  // Resolve niche keywords: nicheId maps to preset category, or accept freeform niche string
  let nicheKeywords: string[] | undefined;
  const nicheId = String(req.body?.nicheId || '').trim();
  const nicheText = String(req.body?.niche || '').trim();
  if (nicheId) {
    const preset = TAM_NICHE_CATEGORIES.find(c => c.id === nicheId);
    if (preset) nicheKeywords = preset.keywords;
  } else if (nicheText) {
    // Freeform: treat each word/phrase as a keyword (comma-separated or single string)
    nicheKeywords = nicheText.split(',').map(s => s.trim()).filter(Boolean);
  }

  const opportunities = await getTamOpportunitiesForUser({
    userId,
    brand,
    domain,
    lookbackDays: Number(req.body?.lookbackDays || 21),
    limit: Number(req.body?.limit || 20),
    nicheKeywords,
  });

  return res.json({ success: true, count: opportunities.length, opportunities, niche: nicheText || nicheId || null });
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
    console.error('[Growth Brain] event ingest failed:', err?.message || err);
    throw err;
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
    console.error('[Growth Brain] summary fetch failed:', err?.message || err);
    throw err;
  }
});

export default router;
