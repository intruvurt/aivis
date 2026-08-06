import { Router, type Request, type Response } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { workspaceRequired } from '../middleware/workspaceRequired.js';
import { usageGate } from '../middleware/usageGate.js';
import { incrementUsage } from '../middleware/incrementUsage.js';
import { requireBillingFeature } from '../middleware/billingEntitlementGate.js';
import {
    startCitationTest,
    getCitationTest,
    getCitationEvidence,
} from '../controllers/citations.controllers.js';

/**
 * Evidence Citation Intelligence Engine
 * -------------------------------------
 * This route is the honest measurement surface for AiVIS Cite Ledger.
 *
 * It does NOT generate content. It measures whether AI answer engines
 * actually cite an entity, and returns the raw evidence (citation results,
 * web-search presence, BRAG evidence IDs) that backs every claim.
 *
 * Every result here traces to the real citation engine (citationTester)
 * and the citation_ledger — never to fabricated or estimated numbers.
 *
 * Contract note: this is a thin, contract-safe facade over the existing
 * `/api/citations` evidence engine. It reuses the same controllers so the
 * underlying evidence pipeline is identical; only the route identity and
 * response envelope make the product separation explicit.
 */
const router = Router();

router.use(authRequired);
router.use(workspaceRequired);

// Starter+ (bragEvidenceIds) — same gate as the underlying evidence engine.
const requireStarterOrHigher = requireBillingFeature('bragEvidenceIds');

/**
 * POST /api/audit/citation
 * Start an evidence-backed citation measurement for a URL + queries.
 * Returns a pending test id; poll GET /api/audit/citation/:id for results.
 */
router.post(
    '/',
    requireStarterOrHigher,
    usageGate,
    incrementUsage,
    async (req: Request, res: Response) => {
        try {
            const { url, queries, platforms } = req.body;
            if (!url || !queries || !Array.isArray(queries)) {
                return res.status(400).json({
                    success: false,
                    error: 'URL and queries array required',
                    code: 'INVALID_PAYLOAD',
                });
            }
            // Delegate to the real evidence engine. No fabrication here.
            return await startCitationTest(req, res);
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : String(err);
            return res.status(500).json({ success: false, error: message });
        }
    },
);

/**
 * GET /api/audit/citation/:id
 * Fetch the evidence-backed citation measurement result.
 */
router.get('/:id', requireStarterOrHigher, async (req: Request, res: Response) => {
    try {
        return await getCitationTest(req, res);
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return res.status(500).json({ success: false, error: message });
    }
});

/**
 * GET /api/audit/citation/:id/evidence
 * Fetch the BRAG evidence trail for a completed citation measurement.
 */
router.get('/:id/evidence', requireStarterOrHigher, async (req: Request, res: Response) => {
    try {
        // The underlying evidence controller reads req.params.testId.
        (req as any).params = { ...req.params, testId: req.params.id };
        return await getCitationEvidence(req, res);
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return res.status(500).json({ success: false, error: message });
    }
});

export default router;
