import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { meetsMinimumTier } from '../../../shared/types.js';
import type { CanonicalTier, LegacyTier } from '../../../shared/types.js';
import { getForensicWorkbenchOverview } from '../services/forensicWorkbenchService.js';

const router = Router();

router.use(authRequired);

const requireAlignmentOrHigher = (req: Request, res: Response, next: NextFunction): void => {
  const user = (req as any).user;
  const userTier = (user?.tier || 'observer') as CanonicalTier | LegacyTier;
  if (!meetsMinimumTier(userTier, 'alignment')) {
    res.status(403).json({
      error: 'Forensic Workbench requires Alignment tier or higher.',
      code: 'TIER_INSUFFICIENT',
      requiredTier: 'alignment',
    });
    return;
  }
  next();
};

router.get('/overview', requireAlignmentOrHigher, async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  const targetUrl = typeof req.query.url === 'string' ? req.query.url : undefined;
  const days = typeof req.query.days === 'string' ? Number(req.query.days) : undefined;

  if (!userId) {
    return res.status(401).json({ success: false, error: 'Unauthorized' });
  }

  try {
    const data = await getForensicWorkbenchOverview({ userId, targetUrl, days });
    return res.json({ success: true, data });
  } catch (err: any) {
    console.error('[forensic-workbench] overview failed:', err?.message || err);
    return res.status(500).json({
      success: false,
      error: 'Forensic workbench data unavailable',
      details: err?.message || 'unknown_error',
    });
  }
});

export default router;
