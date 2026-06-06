/**
 * Dataset Pipeline Routes
 *
 * Signal+ tier gate , high-value dataset pipeline for verified training data
 */

import { createHash, timingSafeEqual } from 'crypto';
import { Router } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { meetsMinimumTier } from '../../../shared/types.js';
import { getUserEntitlements } from '../services/entitlementGuard.js';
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
function sha256Digest(value: string): Buffer {
    return createHash('sha256').update(value, 'utf8').digest();
}

function isTimingSafeServiceKeyMatch(provided: string, expected: string): boolean {
    return timingSafeEqual(sha256Digest(provided), sha256Digest(expected));
}

const requireServiceKey = (req: Request, res: Response, next: NextFunction) => {
    const serviceKey = process.env.AIVIS_SERVICE_KEY;
    if (!serviceKey) {
        return res.status(503).json({
            error: 'Dataset visibility service key is not configured',
            code: 'SERVICE_KEY_NOT_CONFIGURED',
        });
    }
    const provided = req.headers['x-service-key'];
    if (typeof provided !== 'string' || !isTimingSafeServiceKeyMatch(provided, serviceKey)) {
        return res.status(401).json({ error: 'Invalid service key' });
    }
    next();
};
router.post('/visibility/record', requireServiceKey, recordVisibilityObservationEndpoint);

router.use(authRequired);

const requireSignalOrHigher = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const user = (req as any).user;
        if (!user?.id) {
            return res.status(401).json({ error: 'Authentication required', code: 'AUTH_REQUIRED' });
        }

        const entitlements = await getUserEntitlements(user);
        const userTier = entitlements.tier as CanonicalTier | LegacyTier;
        if (!meetsMinimumTier(userTier, 'signal')) {
            return res.status(403).json({
                error: 'Dataset Pipeline requires Signal tier or higher.',
                code: 'TIER_INSUFFICIENT',
                requiredTier: 'signal',
                currentTier: entitlements.tier,
            });
        }

        (req as any).entitlements = entitlements;
        (req as any).user.tier = entitlements.tier;
        next();
    } catch (error) {
        // Entitlement resolution runs several DB queries; a transient DB
        // disconnect here must NOT masquerade as a 500 on a gated route.
        // Surface it as a retryable 503 and log the real cause for diagnosis.
        const message = error instanceof Error ? error.message : String(error || '');
        console.error('[datasetRoutes] requireSignalOrHigher entitlement resolution failed:', message);
        if (isTransientDbDisconnect(error)) {
            return res.status(503).json({
                error: 'Entitlement service temporarily unavailable. Please retry.',
                code: 'ENTITLEMENTS_TEMPORARILY_UNAVAILABLE',
                retryable: true,
            });
        }
        return res.status(503).json({
            error: 'Unable to verify plan entitlements. Please retry.',
            code: 'ENTITLEMENTS_UNRESOLVED',
            retryable: true,
        });
    }
};

function isTransientDbDisconnect(err: unknown): boolean {
    const message = err instanceof Error ? err.message : String(err || '');
    return /EDBHANDLEREXITED|connection to database closed|Connection terminated unexpectedly|ECONNRESET|57P01|08P01/i.test(message);
}

// Read-only metadata (available to all authenticated)
router.get('/verticals', getVerticals);

// Everything else requires Signal+
router.get('/summary', requireSignalOrHigher, getSummary);
router.get('/entries', requireSignalOrHigher, listEntries);
router.post('/ingest', requireSignalOrHigher, ingest);
router.post('/annotate/:id', requireSignalOrHigher, annotate);
router.post('/synthesize', requireSignalOrHigher, synthesize);
// IMPORTANT: register the specific /audit/batch route BEFORE the parameterized
// /audit/:id, otherwise Express matches `batch` as :id → auditEntry('batch') →
// `WHERE id = 'batch'` against a UUID column → Postgres 22P02 → 500.
router.post('/audit/batch', requireSignalOrHigher, auditBatch);
router.post('/audit/:id', requireSignalOrHigher, audit);
router.patch('/review/:id', requireSignalOrHigher, review);
router.get('/proof/:id', requireSignalOrHigher, getProof);
router.delete('/entries/:id', requireSignalOrHigher, removeEntry);

// ── Visibility Layer (migration 025) ──────────────────────────────────────
// GET  /api/dataset/visibility/heat   → snapshot of all entries ranked by visibility
router.get('/visibility/heat', requireSignalOrHigher, getHeatIndex);
// GET  /api/dataset/visibility/stream → SSE stream of live visibility updates
router.get('/visibility/stream', requireSignalOrHigher, streamHeatIndex);

export default router;
