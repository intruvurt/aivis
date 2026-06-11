import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { meetsMinimumTier } from '../../../shared/types.js';
import type { CanonicalTier, LegacyTier } from '../../../shared/types.js';
import { getForensicWorkbenchOverview } from '../services/forensicWorkbenchService.js';
import { createUserNotification } from '../services/notificationService.js';
import { getPool } from '../services/postgresql.js';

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
  const minImpressions =
    typeof req.query.min_impressions_30d === 'string' ? Number(req.query.min_impressions_30d) : undefined;
  const maxCitationRate =
    typeof req.query.max_ai_citation_rate_30d === 'string' ? Number(req.query.max_ai_citation_rate_30d) : undefined;
  const minLostEstimate =
    typeof req.query.min_lost_visibility_estimate === 'string'
      ? Number(req.query.min_lost_visibility_estimate)
      : undefined;

  if (!userId) {
    return res.status(401).json({ success: false, error: 'Unauthorized' });
  }

  try {
    const data = await getForensicWorkbenchOverview({
      userId,
      targetUrl,
      days,
      alertThresholds: {
        min_impressions_30d: minImpressions,
        max_ai_citation_rate_30d: maxCitationRate,
        min_lost_visibility_estimate: minLostEstimate,
      },
    });

    if (data.lost_revenue_alert.triggered) {
      const pool = getPool();
      const { rows } = await pool.query(
        `SELECT id
         FROM notifications
         WHERE user_id = $1
           AND event_type = 'citation_loss'
           AND created_at > NOW() - INTERVAL '12 hours'
           AND COALESCE(metadata->>'signal', '') = 'gsc_aio_disconnect'
         LIMIT 1`,
        [userId]
      );

      if (!rows[0]?.id) {
        await createUserNotification({
          userId,
          eventType: 'citation_loss',
          title: 'Lost Revenue Risk Threshold Triggered',
          message:
            'GSC demand is high but AI citation capture is low. Review Forensic Workbench disconnect diagnostics.',
          metadata: {
            signal: 'gsc_aio_disconnect',
            severity: data.lost_revenue_alert.severity,
            focus_domain: data.focus_domain,
            impressions_30d: data.gsc_to_aio.impressions_30d,
            ai_citation_rate_30d: data.gsc_to_aio.ai_citation_rate_30d,
            lost_visibility_estimate: data.gsc_to_aio.lost_visibility_estimate,
            alert_thresholds: data.alert_thresholds,
          },
        });
      }
    }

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
