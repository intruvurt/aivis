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
import { authRequired } from '../middleware/authRequired.js';
import {
  computeBrandIntegrityScore,
  getUnresolvedThreats,
  resolveThreat,
  triggerAutoRemediation as triggerAutoRemediationService,
} from '../services/brandIntegrityService.js';
import { registerCanonicalFacts, getCanonicalFacts } from '../agents/brandIntegrity/factsRegistry.js';
import type { BrandThreat, CanonicalFact, CanonicalTier } from '@aivis/shared-types';
import { meetsMinimumTier } from '@aivis/shared-types/server';
import {
  ensureMonitorSettingsSchema,
  getMonitorSettings,
  updateMonitorSettings,
} from '../services/monitorSettings.js';

type BrandIntegrityConfigResponse = {
  monitoringEnabled: boolean;
  checkIntervalMinutes: number;
  nextCheckAt: string | null;
  alertChannels: string[];
  canonicalFacts: CanonicalFact[];
  brandName: string | null;
  brandDomain: string | null;
};

function isAllowedBrandIntegrityTier(tier: unknown): boolean {
  return typeof tier === 'string' && meetsMinimumTier(tier as CanonicalTier, 'alignment');
}

function normalizeAlertChannels(value: unknown): string[] {
  if (!Array.isArray(value)) return ['email'];

  const allowed = new Set(['email', 'webhook', 'in_app', 'slack']);
  const channels = value
    .map((item) => String(item || '').trim().toLowerCase())
    .filter((item): item is string => allowed.has(item));

  return channels.length > 0 ? [...new Set(channels)] : ['email'];
}

function areCanonicalFactsValid(facts: CanonicalFact[]): boolean {
  return facts.every((fact) =>
    Boolean(fact.claim && fact.category && fact.verifiedAt && fact.sourceUrl),
  );
}

async function readBrandIntegrityConfig(userId: string): Promise<BrandIntegrityConfigResponse> {
  const pool = getPool();
  await ensureMonitorSettingsSchema();
  const { rows } = await pool.query(
    `SELECT monitoring_enabled, check_interval_minutes, next_check_at, canonical_facts, brand_name, brand_domain
     FROM brand_integrity_configs
     WHERE user_id = $1`,
    [userId],
  );

  // Alert channels live in the user's monitor settings (one place for every
  // monitor), so the Brand Check page and the Monitors page always agree.
  const settings = await getMonitorSettings(userId);
  const prefs = settings.channels.brand_check;
  const alertChannels = (['email', 'in_app', 'slack', 'webhook'] as const).filter((c) => prefs[c]);

  const row = rows[0] as
    | {
        monitoring_enabled: boolean;
        check_interval_minutes: number;
        next_check_at: string | null;
        canonical_facts: CanonicalFact[] | null;
        brand_name: string | null;
        brand_domain: string | null;
      }
    | undefined;

  return {
    monitoringEnabled: Boolean(row?.monitoring_enabled),
    checkIntervalMinutes: Number(row?.check_interval_minutes || 60),
    nextCheckAt: row?.next_check_at || null,
    alertChannels,
    canonicalFacts: Array.isArray(row?.canonical_facts) ? row!.canonical_facts! : [],
    brandName: row?.brand_name || null,
    brandDomain: row?.brand_domain || null,
  };
}

export const brandIntegrityRoutes = Router();

brandIntegrityRoutes.use(authRequired);

brandIntegrityRoutes.get('/config', async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const userTier = req.user?.tier;
  if (!isAllowedBrandIntegrityTier(userTier)) {
    return res.status(403).json({ error: 'Feature requires Alignment tier or above' });
  }

  try {
    const config = await readBrandIntegrityConfig(userId);
    return res.json({ config });
  } catch (err) {
    console.error('[BrandIntegrity] GET /config error:', err);
    return res.status(500).json({ error: 'Failed to fetch config' });
  }
});

brandIntegrityRoutes.put('/config', express.json(), async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const userTier = req.user?.tier;
  if (!isAllowedBrandIntegrityTier(userTier)) {
    return res.status(403).json({ error: 'Feature requires Alignment tier or above' });
  }

  try {
    const {
      monitoringEnabled,
      checkIntervalMinutes,
      alertChannels,
      canonicalFacts,
      brandName,
      brandDomain,
    } = req.body as {
      monitoringEnabled?: boolean;
      checkIntervalMinutes?: number;
      alertChannels?: unknown;
      canonicalFacts?: CanonicalFact[];
      brandName?: unknown;
      brandDomain?: unknown;
    };

    if (typeof monitoringEnabled !== 'boolean') {
      return res.status(400).json({ error: 'monitoringEnabled must be a boolean' });
    }

    const intervalMinutes = Number(checkIntervalMinutes);
    if (!Number.isFinite(intervalMinutes) || intervalMinutes < 15 || intervalMinutes > 1440) {
      return res.status(400).json({ error: 'checkIntervalMinutes must be between 15 and 1440' });
    }

    const facts = Array.isArray(canonicalFacts) ? canonicalFacts : [];
    if (!areCanonicalFactsValid(facts)) {
      return res.status(400).json({
        error: 'Each canonical fact must have claim, category, verifiedAt, and sourceUrl',
      });
    }

    const normalizedChannels = normalizeAlertChannels(alertChannels);
    const cleanBrand = typeof brandName === 'string' ? brandName.trim().slice(0, 100) : null;
    const cleanDomain =
      typeof brandDomain === 'string'
        ? brandDomain.trim().slice(0, 200).replace(/^https?:\/\//, '').replace(/\/.*$/, '')
        : null;
    if (monitoringEnabled && (!cleanBrand || cleanBrand.length < 2)) {
      return res.status(400).json({
        error: 'Type your brand name in step 1 before turning on automatic checks',
      });
    }
    const pool = getPool();
    await ensureMonitorSettingsSchema();

    await pool.query(
      `INSERT INTO brand_integrity_configs (
         user_id,
         monitoring_enabled,
         check_interval_minutes,
         next_check_at,
         alert_channels,
         canonical_facts,
         brand_name,
         brand_domain,
         updated_at
       )
       VALUES (
         $1,
         $2,
         $3,
         CASE WHEN $2 THEN NOW() ELSE NOW() + ($3::text || ' minutes')::interval END,
         $4::text[],
         $5::jsonb,
         $6,
         $7,
         NOW()
       )
       ON CONFLICT (user_id)
       DO UPDATE SET monitoring_enabled = EXCLUDED.monitoring_enabled,
                     check_interval_minutes = EXCLUDED.check_interval_minutes,
                     next_check_at = CASE
                       WHEN EXCLUDED.monitoring_enabled THEN NOW()
                       ELSE NOW() + (EXCLUDED.check_interval_minutes::text || ' minutes')::interval
                     END,
                     alert_channels = EXCLUDED.alert_channels,
                     canonical_facts = EXCLUDED.canonical_facts,
                     brand_name = COALESCE(EXCLUDED.brand_name, brand_integrity_configs.brand_name),
                     brand_domain = COALESCE(EXCLUDED.brand_domain, brand_integrity_configs.brand_domain),
                     updated_at = NOW()`,
      [userId, monitoringEnabled, intervalMinutes, normalizedChannels, JSON.stringify(facts), cleanBrand || null, cleanDomain || null],
    );

    if (alertChannels !== undefined) {
      await updateMonitorSettings(userId, {
        channels: {
          brand_check: {
            email: normalizedChannels.includes('email'),
            webhook: normalizedChannels.includes('webhook'),
            ...(Array.isArray(alertChannels) && alertChannels.includes('in_app') ? { in_app: true } : {}),
            ...(Array.isArray(alertChannels) && alertChannels.includes('slack') ? { slack: true } : {}),
          },
        },
      });
    }

    const config = await readBrandIntegrityConfig(userId);
    return res.json({ saved: true, config });
  } catch (err) {
    console.error('[BrandIntegrity] PUT /config error:', err);
    return res.status(500).json({ error: 'Failed to save config' });
  }
});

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

  // Tier gate: Alignment+ only
  const userTier = req.user?.tier;
  if (!isAllowedBrandIntegrityTier(userTier)) {
    return res.status(403).json({ error: 'Feature requires Alignment tier or above' });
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

  // Tier gate: Alignment+ only
  const userTier = req.user?.tier;
  if (!isAllowedBrandIntegrityTier(userTier)) {
    return res.status(403).json({ error: 'Feature requires Alignment tier or above' });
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

  // Tier gate: Alignment+ only
  const userTier = req.user?.tier;
  if (!isAllowedBrandIntegrityTier(userTier)) {
    return res.status(403).json({ error: 'Feature requires Alignment tier or above' });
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

  // Tier gate: Alignment+ only
  const userTier = req.user?.tier;
  if (!isAllowedBrandIntegrityTier(userTier)) {
    return res.status(403).json({ error: 'Feature requires Alignment tier or above' });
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

  // Tier gate: Alignment+ only (ScoreFix escalation remains internal)
  const userTier = req.user?.tier;
  if (!isAllowedBrandIntegrityTier(userTier)) {
    return res.status(403).json({ error: 'Feature requires Alignment tier or above' });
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

  const userTier = req.user?.tier;
  if (!isAllowedBrandIntegrityTier(userTier)) {
    return res.status(403).json({ error: 'Feature requires Alignment tier or above' });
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
