/**
 * Fixpack Correlation Routes
 *
 * Exposes the BRAG rule → score delta correlation model.
 * Alignment+ required for per-user analysis; aggregate stats are public.
 */

import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { meetsMinimumTier } from '../../../shared/types.js';
import type { CanonicalTier, LegacyTier } from '../../../shared/types.js';
import {
  computeFixpackCorrelation,
  getFixpackTimeline,
  getPublicCorrelationStats,
} from '../services/fixpackCorrelationService.js';

const router = Router();

/* ── Middleware ─────────────────────────────────────────────────────────── */

const requireAlignmentOrHigher = (req: Request, res: Response, next: NextFunction): void => {
  const user = (req as any).user;
  const tier = (user?.tier || 'observer') as CanonicalTier | LegacyTier;
  if (!meetsMinimumTier(tier, 'alignment')) {
    res.status(403).json({
      error: 'Fixpack Correlation requires Alignment tier or higher.',
      code: 'TIER_INSUFFICIENT',
      requiredTier: 'alignment',
    });
    return;
  }
  next();
};

/* ── Public: aggregate platform stats (no user data) ────────────────────── */

/**
 * GET /api/dataset/fixpack-correlation/stats
 * Public endpoint , returns platform-wide aggregate stats.
 */
router.get('/fixpack-correlation/stats', async (_req: Request, res: Response) => {
  try {
    const stats = await getPublicCorrelationStats();
    res.json({ ok: true, data: stats });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: 'Failed to load correlation stats.' });
  }
});

/* ── Authenticated: full correlation report ──────────────────────────────── */

router.use('/fixpack-correlation', authRequired);

/**
 * GET /api/dataset/fixpack-correlation
 * Full BRAG rule → score delta correlation matrix.
 * Returns top_rules sorted by avg_score_delta descending.
 */
router.get('/fixpack-correlation', requireAlignmentOrHigher, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    // signal/agency users can request cross-user aggregate via ?aggregate=true
    const wantAggregate = req.query.aggregate === 'true';
    const effectiveUserId = wantAggregate ? undefined : userId;

    const report = await computeFixpackCorrelation(effectiveUserId ?? undefined);
    res.json({ ok: true, data: report });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: 'Failed to compute fixpack correlation.' });
  }
});

/**
 * GET /api/dataset/fixpack-correlation/timeline
 * Per-user fix event timeline with score_before/after for sparklines.
 * Query params: url (optional filter), limit (default 100)
 */
router.get('/fixpack-correlation/timeline', requireAlignmentOrHigher, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const url = typeof req.query.url === 'string' ? req.query.url : undefined;
    const limitRaw = parseInt(String(req.query.limit || '100'), 10);
    const limit = isNaN(limitRaw) || limitRaw < 1 ? 100 : Math.min(limitRaw, 500);

    const timeline = await getFixpackTimeline(userId, url, limit);
    res.json({ ok: true, data: timeline });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: 'Failed to load fixpack timeline.' });
  }
});

export default router;
