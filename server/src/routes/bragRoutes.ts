/**
 * BRAG Framework Routes
 *
 * Exposes the BRAG framework internally:
 *   POST /api/brag/analyze  — run the four-gate framework on provided inputs
 *   GET  /api/brag/:auditId — retrieve a stored BRAG result
 *
 * These are internal endpoints for the audit pipeline, ScoreFix, and
 * ForensicWorkbench. They require authentication.
 */

import { Router, Request, Response } from 'express';
import { runBragFramework } from '../services/brag/index.js';
import { authRequired } from '../middleware/authRequired.js';
import { getPool } from '../services/postgresql.js';
import { userCanAccessAudit } from '../services/auditAccess.js';

const router = Router();

/**
 * POST /api/brag/analyze
 * Run the four-gate BRAG framework on provided inputs.
 * Body: { url, entityName, evidenceItems, ruleResults, aiRecommendations, scrapeSummary }
 */
router.post('/analyze', authRequired, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const workspaceId = (req as any).workspace?.id ?? null;
    const body = req.body ?? {};

    const url = String(body.url || '').trim();
    if (!url) {
      return res.status(400).json({ success: false, error: 'url is required' });
    }

    const auditId = String(body.auditId || `brag-${Date.now()}`);

    const result = await runBragFramework(
      {
        auditId,
        url,
        entityName: String(body.entityName || url),
        evidenceItems: Array.isArray(body.evidenceItems) ? body.evidenceItems : [],
        ruleResults: Array.isArray(body.ruleResults) ? body.ruleResults : [],
        aiRecommendations: Array.isArray(body.aiRecommendations) ? body.aiRecommendations : [],
        scrapeSummary: body.scrapeSummary ?? undefined,
      },
      { userId, workspaceId, persist: true },
    );

    return res.json({ success: true, data: result });
  } catch (err: any) {
    console.error('[brag/analyze] Error:', err?.message ?? err);
    return res.status(500).json({ success: false, error: 'BRAG analysis failed' });
  }
});

/**
 * GET /api/brag/:auditId
 * Retrieve a stored BRAG result from brag_trail for an audit.
 */
router.get('/:auditId', authRequired, async (req: Request, res: Response) => {
  try {
    const auditId = String(req.params.auditId || '').trim();
    if (!auditId) {
      return res.status(400).json({ success: false, error: 'auditId is required' });
    }
    const userId = String((req as any).user?.id || '');
    if (!userId || !(await userCanAccessAudit(auditId, userId).catch(() => false))) {
      return res.status(404).json({ success: false, error: 'Audit not found' });
    }

    const result = await getPool().query(
      `SELECT id, audit_run_id, recommendation_id, build_source, reference_ids, confidence, ground_output, created_at
         FROM brag_trail
        WHERE audit_run_id = $1
        ORDER BY created_at DESC`,
      [auditId],
    );

    return res.json({
      success: true,
      data: {
        auditId,
        findings: result.rows.map((r) => ({
          brag_id: r.recommendation_id,
          title: Array.isArray(r.reference_ids) ? r.reference_ids[0] : null,
          confidence: r.confidence,
          severity: r.ground_output?.severity ?? null,
          remediation: r.ground_output?.remediation ?? null,
          created_at: r.created_at,
        })),
      },
    });
  } catch (err: any) {
    console.error('[brag/:auditId] Error:', err?.message ?? err);
    return res.status(500).json({ success: false, error: 'Failed to load BRAG result' });
  }
});

export default router;