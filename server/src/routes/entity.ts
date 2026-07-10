// server/src/routes/entity.ts
// Entity fingerprint, blocklist, collision detection, and anchor score routes.
// All routes require authentication. Alignment+ tier required.

import { Router } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { meetsMinimumTier } from '@aivis/shared-types/server';
import type { CanonicalTier, LegacyTier } from '@aivis/shared-types';
import type { Request, Response, NextFunction } from 'express';
import {
  buildKgCorrectionBriefHandler,
  deleteKgKeyHandler,
  getKgKeyStatusHandler,
  getFingerprintHandler,
  upsertFingerprintHandler,
  upsertKgKeyHandler,
  getBlocklistHandler,
  addBlocklistEntryHandler,
  removeBlocklistEntryHandler,
  detectCollisionsHandler,
  acceptBlocklistSuggestionsHandler,
  getAnchorScoreHandler,
  getAuditRunsHandler,
  ingestEntityHandler,
  getEntityHealthHandler,
  runEntityAuditHandler,
  diagnoseEntityHandler,
  clarifyEntityHandler,
  reinforceEntityHandler,
  simulateEntityHandler,
  publishEntityHandler,
} from '../controllers/entity.controllers.js';
import { getEntityLinks, linkEntity } from '../services/externalEntityLinkingService.js';

const router = Router();

router.use(authRequired);

const requireAlignmentOrHigher = (req: Request, res: Response, next: NextFunction) => {
  const user = (req as any).user;
  const userTier = (user?.tier || 'observer') as CanonicalTier | LegacyTier;
  if (!meetsMinimumTier(userTier, 'alignment')) {
    return res.status(403).json({
      error: 'Entity fingerprinting requires an Alignment or Signal plan.',
      code: 'TIER_INSUFFICIENT',
      requiredTier: 'alignment',
    });
  }
  next();
};

// ── Fingerprint CRUD ─────────────────────────────────────────────────────────
router.get('/kg-key', requireAlignmentOrHigher, getKgKeyStatusHandler);
router.put('/kg-key', requireAlignmentOrHigher, upsertKgKeyHandler);
router.delete('/kg-key', requireAlignmentOrHigher, deleteKgKeyHandler);
router.post('/kg-workbench/brief', requireAlignmentOrHigher, buildKgCorrectionBriefHandler);

router.get('/fingerprint', requireAlignmentOrHigher, getFingerprintHandler);
router.put('/fingerprint', requireAlignmentOrHigher, upsertFingerprintHandler);

// ── Blocklist CRUD ───────────────────────────────────────────────────────────
router.get('/blocklist', requireAlignmentOrHigher, getBlocklistHandler);
router.post('/blocklist', requireAlignmentOrHigher, addBlocklistEntryHandler);
router.delete('/blocklist/:id', requireAlignmentOrHigher, removeBlocklistEntryHandler);

// ── Collision detection ──────────────────────────────────────────────────────
router.post('/detect-collisions', requireAlignmentOrHigher, detectCollisionsHandler);
router.post('/accept-blocklist', requireAlignmentOrHigher, acceptBlocklistSuggestionsHandler);

// ── Anchor score & audit runs ────────────────────────────────────────────────
router.get('/anchor-score', requireAlignmentOrHigher, getAnchorScoreHandler);
router.get('/audit-runs', requireAlignmentOrHigher, getAuditRunsHandler);

// ── External entity links ────────────────────────────────────────────────────
router.get('/external-links/:entityName', requireAlignmentOrHigher, async (req: Request, res: Response) => {
  const entityName = Array.isArray(req.params.entityName) ? req.params.entityName[0] : req.params.entityName;
  try {
    const links = await getEntityLinks(decodeURIComponent(entityName));
    res.json({ entity_name: entityName, links });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve entity links' });
  }
});

router.post('/external-links/:entityName/refresh', requireAlignmentOrHigher, async (req: Request, res: Response) => {
  const entityName = Array.isArray(req.params.entityName) ? req.params.entityName[0] : req.params.entityName;
  const entityType: string = req.body?.entity_type ?? 'Organization';
  try {
    const result = await linkEntity(decodeURIComponent(entityName), entityType);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Entity linking failed' });
  }
});

// ── Entity OS surface ────────────────────────────────────────────────────────
router.post('/ingest', requireAlignmentOrHigher, ingestEntityHandler);
router.get('/:id/health', requireAlignmentOrHigher, getEntityHealthHandler);
router.post('/:id/audit', requireAlignmentOrHigher, runEntityAuditHandler);
router.post('/:id/diagnose', requireAlignmentOrHigher, diagnoseEntityHandler);
router.post('/:id/clarify', requireAlignmentOrHigher, clarifyEntityHandler);
router.post('/:id/reinforce', requireAlignmentOrHigher, reinforceEntityHandler);
router.post('/:id/simulate', requireAlignmentOrHigher, simulateEntityHandler);
router.post('/:id/publish', requireAlignmentOrHigher, publishEntityHandler);

export default router;
