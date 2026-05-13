/**
 * Brand Integrity Routes
 *
 * API endpoints for:
 * - Fetching active threats
 * - Computing brand integrity score
 * - Registering canonical facts
 * - Manually triggering remediation
 */

import express, { Router } from 'express';
import { getPool } from '../services/postgresql.js';
import {
  computeBrandIntegrityScore,
  getUnresolvedThreats,
  resolveThreat,
  triggerAutoRemediation as triggerAutoRemediationService,
} from '../services/brandIntegrityService.js';
import { registerCanonicalFacts, getCanonicalFacts } from '../agents/brandIntegrity/factsRegistry.js';
import type { BrandThreat, CanonicalFact } from '../../../shared/types.js';

export const brandIntegrityRoutes = Router();

/**
 * GET /api/brand-integrity/threats
 *
 * Fetch all unresolved brand threats for the authenticated user.
 * Ordered by severity (CRITICAL first) and recency.
 */
brandIntegrityRoutes.get('/threats', async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  // Tier gate: Signal+ only
  const allowedTiers = ['signal', 'agency', 'scorefix'];
  const userTier = req.user?.tier;
  if (!userTier || !allowedTiers.includes(userTier)) {
    return res.status(403).json({ error: 'Feature requires Signal tier or above' });
  }

  try {
    const threats = await getUnresolvedThreats(userId, 50);
    return res.json({ threats });
  } catch (err) {
    console.error('[BrandIntegrity] GET /threats error:', err);
    return res.status(500).json({ error: 'Failed to fetch threats' });
  }
});

/**
 * GET /api/brand-integrity/score
 *
 * Compute the current brand integrity score (0-100).
 * Based on threat density and severity over last 30 days.
 */
brandIntegrityRoutes.get('/score', async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  // Tier gate: Signal+ only
  const allowedTiers = ['signal', 'agency', 'scorefix'];
  const userTier = req.user?.tier;
  if (!userTier || !allowedTiers.includes(userTier)) {
    return res.status(403).json({ error: 'Feature requires Signal tier or above' });
  }

  try {
    const score = await computeBrandIntegrityScore(userId);
    return res.json({ score });
  } catch (err) {
    console.error('[BrandIntegrity] GET /score error:', err);
    return res.status(500).json({ error: 'Failed to compute score' });
  }
});

/**
 * GET /api/brand-integrity/facts
 *
 * Fetch registered canonical facts for hallucination detection.
 */
brandIntegrityRoutes.get('/facts', async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  // Tier gate: Signal+ only
  const allowedTiers = ['signal', 'agency', 'scorefix'];
  const userTier = req.user?.tier;
  if (!userTier || !allowedTiers.includes(userTier)) {
    return res.status(403).json({ error: 'Feature requires Signal tier or above' });
  }

  try {
    const facts = await getCanonicalFacts(userId);
    return res.json({ facts });
  } catch (err) {
    console.error('[BrandIntegrity] GET /facts error:', err);
    return res.status(500).json({ error: 'Failed to fetch facts' });
  }
});

/**
 * POST /api/brand-integrity/facts
 *
 * Register or update canonical facts for hallucination detection.
 * These are ground-truth claims that the monitor agent uses to detect false statements about your brand.
 *
 * Request body:
 * {
 *   facts: CanonicalFact[]
 * }
 */
brandIntegrityRoutes.post('/facts', async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  // Tier gate: Signal+ only
  const allowedTiers = ['signal', 'agency', 'scorefix'];
  const userTier = req.user?.tier;
  if (!userTier || !allowedTiers.includes(userTier)) {
    return res.status(403).json({ error: 'Feature requires Signal tier or above' });
  }

  try {
    const { facts } = req.body as { facts: CanonicalFact[] };

    if (!Array.isArray(facts) || facts.length === 0) {
      return res.status(400).json({ error: 'facts must be a non-empty array' });
    }

    // Validate each fact has required fields
    for (const fact of facts) {
      if (!fact.claim || !fact.category || !fact.verifiedAt || !fact.sourceUrl) {
        return res.status(400).json({
          error: 'Each fact must have claim, category, verifiedAt, and sourceUrl',
        });
      }
    }

    await registerCanonicalFacts(userId, facts);
    return res.json({ registered: facts.length });
  } catch (err) {
    console.error('[BrandIntegrity] POST /facts error:', err);
    return res.status(500).json({ error: 'Failed to register facts' });
  }
});

/**
 * POST /api/brand-integrity/remediate/:threatId
 *
 * Manually trigger remediation for a specific threat.
 * Creates a ScoreFix job if the threat is auto-remediable.
 *
 * Request body:
 * {
 *   resolutionMethod?: 'manual_scorefix' | 'manual_other'
 * }
 */
brandIntegrityRoutes.post('/remediate/:threatId', async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  // Tier gate: Signal+ only (ScoreFix)
  const allowedTiers = ['signal', 'agency', 'scorefix'];
  const userTier = req.user?.tier;
  if (!userTier || !allowedTiers.includes(userTier)) {
    return res.status(403).json({ error: 'Feature requires Signal tier or above' });
  }

  try {
    const { threatId } = req.params;
    const { resolutionMethod } = req.body as { resolutionMethod?: string };

    const pool = getPool();

    // Fetch the threat
    const { rows } = await pool.query(
      `SELECT * FROM brand_threats WHERE id = $1 AND user_id = $2`,
      [threatId, userId],
    );

    if (!rows.length) {
      return res.status(404).json({ error: 'Threat not found' });
    }

    const threat = rows[0] as BrandThreat;

    // If it's auto-remediable, trigger ScoreFix
    if (threat.autoRemediable) {
      // Route threat through the ScoreFix remediation pipeline.
      await triggerAutoRemediationService(userId, [threat]);

      return res.json({
        remediated: true,
        method: 'auto_scorefix',
        message: 'ScoreFix job created for this threat',
      });
    } else {
      // Mark as manually resolved with custom method
      const method = resolutionMethod || 'manual_other';
      const success = await resolveThreat(threatId, userId, method);

      if (success) {
        return res.json({
          remediated: true,
          method,
          message: 'Threat marked as resolved',
        });
      } else {
        return res.status(500).json({ error: 'Failed to mark threat as resolved' });
      }
    }
  } catch (err) {
    console.error('[BrandIntegrity] POST /remediate error:', err);
    return res.status(500).json({ error: 'Failed to trigger remediation' });
  }
});

/**
 * POST /api/brand-integrity/resolve/:threatId
 *
 * Manually mark a threat as resolved.
 *
 * Request body:
 * {
 *   resolutionMethod: string (e.g., 'manual_fix', 'disputed', 'false_positive')
 * }
 */
brandIntegrityRoutes.post('/resolve/:threatId', async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const allowedTiers = ['signal', 'agency', 'scorefix'];
  const userTier = req.user?.tier;
  if (!userTier || !allowedTiers.includes(userTier)) {
    return res.status(403).json({ error: 'Feature requires Signal tier or above' });
  }

  try {
    const { threatId } = req.params;
    const { resolutionMethod } = req.body as { resolutionMethod: string };

    if (!resolutionMethod) {
      return res.status(400).json({ error: 'resolutionMethod is required' });
    }

    const success = await resolveThreat(threatId, userId, resolutionMethod);

    if (success) {
      return res.json({ resolved: true, resolutionMethod });
    } else {
      return res.status(404).json({ error: 'Threat not found or already resolved' });
    }
  } catch (err) {
    console.error('[BrandIntegrity] POST /resolve error:', err);
    return res.status(500).json({ error: 'Failed to resolve threat' });
  }
});

export default brandIntegrityRoutes;
