/**
 * Dataset Pipeline Routes
 *
 * Signal+ tier gate — high-value dataset pipeline for verified training data
 */

import { Router } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { meetsMinimumTier } from '../../../shared/types.js';
import type { CanonicalTier, LegacyTier } from '../../../shared/types.js';
import type { Request, Response, NextFunction } from 'express';
import {
    getVerticals,
    getSummary,
    listEntries,
    ingest,
    annotate,
    synthesize,
    audit,
    auditBatch,
    review,
    getProof,
    removeEntry,
    getHeatIndex,
    streamHeatIndex,
    recordVisibilityObservationEndpoint,
} from '../controllers/dataset.controllers.js';

const router = Router();

// ── Internal service endpoint (Cloudflare visibility-worker → server) ──────
// POST /api/dataset/visibility/record → accepts X-Service-Key, no JWT required
const requireServiceKey = (req: Request, res: Response, next: NextFunction) => {
    const serviceKey = process.env.AIVIS_SERVICE_KEY;
    if (!serviceKey) {
        if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
            return res.status(503).json({
                error: 'Dataset visibility service key is not configured',
                code: 'SERVICE_KEY_NOT_CONFIGURED',
            });
        }
        return next(); // local/dev fallback
    }
    const provided = req.headers['x-service-key'];
    if (!provided || provided !== serviceKey) {
        return res.status(401).json({ error: 'Invalid service key' });
    }
    next();
};
router.post('/visibility/record', requireServiceKey, recordVisibilityObservationEndpoint);

router.use(authRequired);

const requireSignalOrHigher = (req: Request, res: Response, next: NextFunction) => {
    const user = (req as any).user;
    const userTier = (user?.tier || 'observer') as CanonicalTier | LegacyTier;
    if (!meetsMinimumTier(userTier, 'signal')) {
        return res.status(403).json({
            error: 'Dataset Pipeline requires Signal tier or higher.',
            code: 'TIER_INSUFFICIENT',
            requiredTier: 'signal',
        });
    }
    next();
};

// Read-only metadata (available to all authenticated)
router.get('/verticals', getVerticals);

// Everything else requires Signal+
router.get('/summary', requireSignalOrHigher, getSummary);
router.get('/entries', requireSignalOrHigher, listEntries);
router.post('/ingest', requireSignalOrHigher, ingest);
router.post('/annotate/:id', requireSignalOrHigher, annotate);
router.post('/synthesize', requireSignalOrHigher, synthesize);
router.post('/audit/:id', requireSignalOrHigher, audit);
router.post('/audit/batch', requireSignalOrHigher, auditBatch);
router.patch('/review/:id', requireSignalOrHigher, review);
router.get('/proof/:id', requireSignalOrHigher, getProof);
router.delete('/entries/:id', requireSignalOrHigher, removeEntry);

// ── Visibility Layer (migration 025) ──────────────────────────────────────
// GET  /api/dataset/visibility/heat   → snapshot of all entries ranked by visibility
router.get('/visibility/heat', requireSignalOrHigher, getHeatIndex);
// GET  /api/dataset/visibility/stream → SSE stream of live visibility updates
router.get('/visibility/stream', requireSignalOrHigher, streamHeatIndex);

export default router;
