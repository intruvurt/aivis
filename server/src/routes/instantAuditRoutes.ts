/**
 * instantAuditRoutes.ts
 * 
 * API routes for the instant audit workflow:
 * - POST /api/v1/audit/instant - start an audit
 * - GET /api/v1/audit/{scanId}/progress - poll audit progress
 * - POST /api/v1/audit/{scanId}/hardening-suggestions - get prioritized fixes
 * 
 * Evidence-first design: all results are ledger-backed.
 */

import { Router, Request, Response } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { usageGate } from '../middleware/usageGate.js';
import { incrementUsage } from '../middleware/incrementUsage.js';

const router = Router();
const LEDGER_ONLY_ERROR_PAYLOAD = {
    error: 'Instant audit simulation routes were removed. Use /api/analyze for evidence-backed execution.',
    code: 'INSTANT_AUDIT_REMOVED',
};

/**
 * POST /api/v1/audit/instant
 * 
 * Initiates an instant audit scan.
 * 
 * Request:
 * {
 *   url: string
 *   entitySeed?: string
 *   executionClass?: 'fast' | 'standard' | 'deep'
 *   includeCompetitors?: boolean
 * }
 * 
 * Response:
 * {
 *   scanId: string
 *   status: 'queued' | 'executing'
 *   expectedDuration: number (seconds)
 * }
 */
router.post('/audit/instant', authRequired, usageGate, incrementUsage, async (req: Request, res: Response) => {
    try {
        return res.status(410).json(LEDGER_ONLY_ERROR_PAYLOAD);
    } catch (err) {
        console.error('Instant audit error:', err);
        res.status(500).json({ error: 'Audit initiation failed' });
    }
});

/**
 * GET /api/v1/audit/{scanId}/progress
 * 
 * Poll the current progress of an audit scan.
 * 
 * Response:
 * {
 *   progress: number (0-100)
 *   currentStage: string
 *   complete: boolean
 *   braScore?: number
 *   findings?: Finding[]
 *   hardeningActions?: HardeningAction[]
 * }
 */
router.get('/audit/:scanId/progress', authRequired, async (req: Request, res: Response) => {
    try {
        return res.status(410).json(LEDGER_ONLY_ERROR_PAYLOAD);
    } catch (err) {
        console.error('Progress poll error:', err);
        res.status(500).json({ error: 'Progress retrieval failed' });
    }
});

/**
 * POST /api/v1/audit/{scanId}/apply-hardening
 * 
 * Apply one or more hardening actions to a page.
 * In production, this would trigger a PR creation workflow or auto-fix service.
 */
router.post(
    '/audit/:scanId/apply-hardening',
    authRequired,
    async (req: Request, res: Response) => {
        try {
            return res.status(501).json({
                error: 'Hardening simulation endpoint was removed. Use evidence-backed fix routes.',
                code: 'HARDENING_NOT_IMPLEMENTED',
            });
        } catch (err) {
            console.error('Hardening apply error:', err);
            res.status(500).json({ error: 'Hardening application failed' });
        }
    }
);

export default router;
