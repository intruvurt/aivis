import { Router } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { meetsMinimumTier } from '../../../shared/types.js';
import type { CanonicalTier, LegacyTier } from '../../../shared/types.js';
import type { Request, Response, NextFunction } from 'express';
import {
  runMentionScan,
  enqueueRssIngestionHandler,
  ingestUrlReplayHandler,
  getMentionHistoryHandler,
  getMentionTimelineHandler,
  getMentionKPIHandler,
  getMentionKPIHistoryHandler,
  computeMentionJuiceHandler,
  getMentionJuiceSnapshotHandler,
  getMentionJuiceHistoryHandler,
  getInfluenceSummaryHandler,
  getInfluenceEntityHandler,
} from '../controllers/mentions.controllers.js';

const router = Router();

// All mention routes require authentication
router.use(authRequired);

// Tier gate: Starter or higher
const requireStarterOrHigher = (req: Request, res: Response, next: NextFunction) => {
  const user = (req as any).user;
  const userTier = (user?.tier || 'observer') as CanonicalTier | LegacyTier;
  if (!meetsMinimumTier(userTier, 'starter')) {
    return res.status(403).json({
      error: 'Brand mention tracking requires Starter tier or higher.',
      code: 'TIER_INSUFFICIENT',
      requiredTier: 'starter',
    });
  }
  next();
};

// POST /api/mentions/scan - run a live mention scan
router.post('/scan', requireStarterOrHigher, runMentionScan);

// POST /api/mentions/ingest/rss - push one RSS document into ingestion queue
router.post('/ingest/rss', requireStarterOrHigher, enqueueRssIngestionHandler);

// POST /api/mentions/ingest/url - fetch URL content, enqueue, and return persisted IDs
router.post('/ingest/url', requireStarterOrHigher, ingestUrlReplayHandler);

// GET /api/mentions/history - get stored mentions for current user
router.get('/history', requireStarterOrHigher, getMentionHistoryHandler);

// GET /api/mentions/timeline - daily mention counts over past N days
router.get('/timeline', requireStarterOrHigher, getMentionTimelineHandler);

// GET /api/mentions/kpi - compute live KPI dashboard metrics
router.get('/kpi', requireStarterOrHigher, getMentionKPIHandler);

// GET /api/mentions/kpi/history - historical KPI snapshots for trend charts
router.get('/kpi/history', requireStarterOrHigher, getMentionKPIHistoryHandler);

// ─────────────────────────────────────────────────────────────────────────────
// MentionJuice Score (Starter+)
// ─────────────────────────────────────────────────────────────────────────────

// POST /api/mentions/juice - compute live credibility-weighted MentionJuice Score
router.post('/juice', requireStarterOrHigher, computeMentionJuiceHandler);

// GET /api/mentions/juice/snapshot?brand=XYZ - fetch latest snapshot
router.get('/juice/snapshot', requireStarterOrHigher, getMentionJuiceSnapshotHandler);

// GET /api/mentions/juice/history?brand=XYZ - score trend history
router.get('/juice/history', requireStarterOrHigher, getMentionJuiceHistoryHandler);

// GET /api/mentions/influence/summary - persisted graph-backed influence leaderboard
router.get('/influence/summary', requireStarterOrHigher, getInfluenceSummaryHandler);

// GET /api/mentions/influence/entity/:entityId - persisted graph topology for one entity
router.get('/influence/entity/:entityId', requireStarterOrHigher, getInfluenceEntityHandler);

export default router;
