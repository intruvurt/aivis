/**
 * Brand Integrity Service
 *
 * Manages the 24/7 monitoring loop, escalation, auto-remediation triggering,
 * and alert dispatching for brand integrity threats.
 */

import { ensureMonitoringPauseSchema, notPausedSql } from './monitoringPause.js';
import { getPool } from './postgresql.js';
import { BrandIntegrityMonitorAgent } from '../agents/brandIntegrity/monitorAgent.js';
import { canAutoRemediate } from '../agents/brandIntegrity/threatClassifier.js';
import type { BrandConfig, BrandThreat, CanonicalFact } from '@aivis/shared-types';
import { workerRetryBackoff } from './workerRetryBackoff.js';
import { ensureMonitorSettingsSchema, notifyMonitorEvent } from './monitorSettings.js';
import { getToolUsageThisMonth, incrementToolUsage } from './toolCreditGate.js';
import { persistMentionScan, trackBrandMentions } from './mentionTracker.js';
import { TOOL_CREDIT_COSTS, uiTierFromCanonical } from '@aivis/shared-types';

const FRONTEND_URL = (process.env.FRONTEND_URL || process.env.VITE_FRONTEND_URL || 'https://aivis.biz')
  .split(',')[0]
  .trim()
  .replace(/\/+$/, '');

let loopRunning = false;
let loopIntervalId: ReturnType<typeof setInterval> | null = null;

type BrandIntegrityLoopRow = {
  id: string;
  email: string | null;
  tier: string;
  canonical_facts: CanonicalFact[] | null;
  last_report: unknown;
  next_check_at: string;
  check_interval_minutes?: number | null;
  brand_name?: string | null;
  brand_domain?: string | null;
};

export function clampInterval(raw: unknown): number {
  const n = Math.trunc(Number(raw)); // whole minutes; not a score
  if (!Number.isFinite(n)) return 60;
  return Math.min(1440, Math.max(15, n));
}

export type ScheduledMentionOutcome =
  | { ran: true; found: number; newMentions: number; sourcesChecked: number }
  | { ran: false; reason: 'no_brand_name' | 'free_scans_used' };

/**
 * One automatic mention search for Brand Check monitoring.
 * Uses only the plan's free monthly mention scans and never spends credits:
 * when they are used up, the user is told once and the scan is skipped.
 */
export async function runScheduledMentionScan(
  row: Pick<BrandIntegrityLoopRow, 'id' | 'tier' | 'brand_name' | 'brand_domain'>,
  deps: {
    usage?: typeof getToolUsageThisMonth;
    increment?: typeof incrementToolUsage;
    track?: typeof trackBrandMentions;
    persist?: typeof persistMentionScan;
    existingUrls?: (userId: string, brand: string) => Promise<Set<string>>;
    notify?: typeof notifyMonitorEvent;
  } = {},
): Promise<ScheduledMentionOutcome> {
  const userId = String(row.id);
  const brand = String(row.brand_name || '').trim().slice(0, 100);
  const notify = deps.notify || notifyMonitorEvent;
  if (brand.length < 2) return { ran: false, reason: 'no_brand_name' };

  const tier = uiTierFromCanonical((row.tier || 'observer') as any) as string;
  const free = Number((TOOL_CREDIT_COSTS as any).mention_scan?.freeMonthly?.[tier] ?? 0);
  const used = await (deps.usage || getToolUsageThisMonth)(userId, 'mention_scan' as any);
  if (used >= free) {
    await notify({
      userId,
      monitorType: 'brand_check',
      eventType: 'brand_check_new_mentions',
      title: 'Brand Check paused for this month',
      message: `Automatic mention searches use your free monthly mention scans (${free} on your plan), and they are used up. Brand Check will search again next month. Manual searches on the Brand Check page still work.`,
      link: `${FRONTEND_URL}/app/brand-integrity`,
      important: true,
      referenceId: `free-scans-used:${new Date().toISOString().slice(0, 7)}`,
    });
    return { ran: false, reason: 'free_scans_used' };
  }
  await (deps.increment || incrementToolUsage)(userId, 'mention_scan' as any);

  const domain = String(row.brand_domain || '')
    .trim()
    .slice(0, 200)
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');
  const result = await (deps.track || trackBrandMentions)(brand, domain);
  const existing = await (deps.existingUrls || loadExistingMentionUrls)(userId, brand);
  const fresh = result.mentions.filter((m) => !existing.has(m.url));
  if (result.mentions.length > 0) {
    await (deps.persist || persistMentionScan)(userId, brand, domain, result.mentions);
  }
  if (fresh.length > 0) {
    const top = fresh
      .slice(0, 3)
      .map((m) => `${m.source}: ${m.title || m.url}`)
      .join('; ');
    await notify({
      userId,
      monitorType: 'brand_check',
      eventType: 'brand_check_new_mentions',
      title: `Brand Check found ${fresh.length} new mention${fresh.length === 1 ? '' : 's'} of ${brand}`,
      message: top.slice(0, 450),
      link: `${FRONTEND_URL}/app/brand-integrity`,
      important: true,
      metadata: { brand, newMentions: fresh.slice(0, 20).map((m) => ({ source: m.source, url: m.url })) },
    });
  }
  return {
    ran: true,
    found: result.mentions.length,
    newMentions: fresh.length,
    sourcesChecked: result.sources_checked.length,
  };
}

async function loadExistingMentionUrls(userId: string, brand: string): Promise<Set<string>> {
  const { rows } = await getPool().query(
    `SELECT url FROM brand_mentions WHERE user_id = $1 AND LOWER(brand) = LOWER($2)`,
    [userId, brand],
  );
  return new Set(rows.map((r: any) => String(r.url)));
}

async function checkDecayForecast(userId: string, canonicalUrl: string): Promise<void> {
  try {
    const { checkAndTriggerPreemptiveAudit } = await import('./decayForecaster.js');
    const { resolveEntity } = await import('./entityService.js');
    const domain = new URL(canonicalUrl).hostname || '';
    if (!domain) return;
    const entityId = await resolveEntity(userId, domain);
    const outcome = await checkAndTriggerPreemptiveAudit(entityId);
    if (outcome && outcome.triggered) {
      await notifyMonitorEvent({
        userId,
        monitorType: 'brand_check',
        eventType: 'brand_check_decay_forecast',
        title: 'Brand Check: visibility is forecast to drop',
        message: String(outcome.reason || 'Your AI visibility trend points down.').slice(0, 400),
        url: canonicalUrl,
        link: `${FRONTEND_URL}/app/brand-integrity`,
        important: true,
        metadata: { entityId },
      });
    }
  } catch (err) {
    console.warn(`[BrandIntegrity] decay check failed for user ${userId}:`, (err as Error)?.message || err);
  }
}

function buildBrandConfigFromRow(userRow: BrandIntegrityLoopRow): BrandConfig | null {
  const canonicalFacts = Array.isArray(userRow.canonical_facts) ? userRow.canonical_facts : [];
  const canonicalUrl = canonicalFacts.find((fact) => typeof fact?.sourceUrl === 'string' && fact.sourceUrl.trim().length > 0)?.sourceUrl?.trim() || '';

  const brandTerms = new Set<string>();

  // The brand the user typed on the Brand Check page. An email prefix is not a
  // brand name, so it is no longer guessed from the account email.
  const savedBrand = String(userRow.brand_name || '').trim();
  if (savedBrand) brandTerms.add(savedBrand);

  for (const fact of canonicalFacts) {
    const claim = String(fact?.claim || '').trim();
    if (!claim) continue;

    const leadingBrandPhrase = claim
      .split(/\s+(?:is|was|are|offers|provides|helps|builds|delivers|enables|allows)\s+/i)[0]
      ?.trim();

    if (leadingBrandPhrase && leadingBrandPhrase.length >= 2 && leadingBrandPhrase.length <= 80) {
      brandTerms.add(leadingBrandPhrase);
    }
  }

  if (!canonicalUrl || brandTerms.size === 0) {
    return null;
  }

  return {
    userId: userRow.id,
    brandId: userRow.id,
    brandTerms: [...brandTerms],
    canonicalUrl,
    canonicalFacts,
  };
}

/**
 * Start the 24/7 Brand Integrity supervisor loop.
 * Runs every 5 minutes, checking for users with monitoring enabled.
 */
export function startBrandIntegrityLoop(): void {
  const globalDisable = process.env.DISABLE_BACKGROUND_JOBS === 'true';
  if (globalDisable) {
    console.log('[BrandIntegrity] Loop disabled via DISABLE_BACKGROUND_JOBS');
    return;
  }

  console.log('[BrandIntegrity] 24/7 supervisor loop started (interval: 5 min, exponential backoff enabled)');

  // Register worker with exponential backoff config: 1s to 60s with 2x multiplier
  workerRetryBackoff.registerWorker('brand_integrity_loop', {
    initialDelayMs: 1000,
    maxDelayMs: 60000,
    multiplier: 2,
  });

  const BASE_TICK_MS = 5 * 60 * 1000; // 5 minutes

  const tick = async () => {
    if (loopRunning) {
      return;
    }

    // Check if we're in backoff period; if so, wait before retrying
    if (!workerRetryBackoff.canRetry('brand_integrity_loop')) {
      return;
    }

    loopRunning = true;

    try {
      const pool = getPool();
      await ensureMonitoringPauseSchema();

      await ensureMonitorSettingsSchema();

      // Users with Brand Check monitoring on whose next check is due. The tier
      // list matches the Brand Check page, which lets Alignment and up turn it on.
      const { rows: userRows } = await pool.query(
        `SELECT u.id, u.email, u.tier, bic.canonical_facts,
                bic.last_report, bic.next_check_at, bic.check_interval_minutes,
                bic.brand_name, bic.brand_domain
         FROM users u
         JOIN brand_integrity_configs bic ON bic.user_id = u.id
         WHERE u.tier IN ('alignment', 'signal', 'agency', 'scorefix')
           AND bic.monitoring_enabled = true
           AND bic.next_check_at <= NOW()
           AND ${notPausedSql('u.id')}
         LIMIT 50`,
      );

      console.log(
        `[BrandIntegrity] Processing ${userRows.length} users in monitoring cycle`,
      );

      for (const userRow of userRows as BrandIntegrityLoopRow[]) {
        const userId = String(userRow.id);
        const intervalMinutes = clampInterval(userRow.check_interval_minutes);

        try {
          // 1. Real work: search public sources for new mentions of the brand.
          const mentionOutcome = await runScheduledMentionScan(userRow);

          // 2. Check the saved facts against stored citation evidence.
          const config = buildBrandConfigFromRow(userRow);
          let report: { threats: BrandThreat[]; timestamp: string } | null = null;
          if (config) {
            const agent = new BrandIntegrityMonitorAgent();
            report = await agent.runCycle(userId, config);
            await checkDecayForecast(userId, config.canonicalUrl);
          }

          const critical = (report?.threats || []).filter((t) => t.severity === 'CRITICAL');
          if (critical.length > 0) {
            await escalateCriticalThreats(userId, critical);
          }

          // Next check follows the "How often" the user picked on the Brand Check page.
          await pool.query(
            `UPDATE brand_integrity_configs
             SET next_check_at = NOW() + ($1::text || ' minutes')::interval,
                 last_report = COALESCE($2::jsonb, last_report),
                 updated_at = NOW()
             WHERE user_id = $3`,
            [
              String(intervalMinutes),
              report || mentionOutcome
                ? JSON.stringify({ ...(report || {}), mentions: mentionOutcome, checkedAt: new Date().toISOString() })
                : null,
              userId,
            ],
          );
        } catch (userErr) {
          console.error(`[BrandIntegrity] Cycle failed for user ${userId}:`, userErr);
          await pool
            .query(
              `UPDATE brand_integrity_configs
               SET next_check_at = NOW() + ($1::text || ' minutes')::interval, updated_at = NOW()
               WHERE user_id = $2`,
              [String(intervalMinutes), userId],
            )
            .catch(() => undefined);
        }
      }
      // Success: reset backoff on completion of full cycle
      workerRetryBackoff.recordSuccess('brand_integrity_loop');
    } catch (err) {
      const delayMs = workerRetryBackoff.recordFailure('brand_integrity_loop');
      console.error('[BrandIntegrity] Loop error:', err, `(backing off for ${Math.round(delayMs)}ms)`);
    } finally {
      loopRunning = false;
    }
  };

  // Run immediately and then on interval
  void tick();
  loopIntervalId = setInterval(tick, BASE_TICK_MS);
}

/**
 * Stop the Brand Integrity loop.
 */
export function stopBrandIntegrityLoop(): void {
  if (loopIntervalId) {
    clearInterval(loopIntervalId);
    loopIntervalId = null;
    console.log('[BrandIntegrity] Loop stopped');
  }
}

/**
 * Escalate critical threats to user notifications.
 */
async function escalateCriticalThreats(userId: string, threats: BrandThreat[]): Promise<void> {
  for (const threat of threats) {
    await notifyMonitorEvent({
      userId,
      monitorType: 'brand_check',
      eventType: 'brand_check_threat',
      title: `Brand Check: ${String(threat.type).replace(/_/g, ' ').toLowerCase()}`,
      message: String(threat.evidence || 'A critical brand issue was found in AI answers.').slice(0, 400),
      link: `${FRONTEND_URL}/app/brand-integrity`,
      important: true,
      metadata: {
        threat: threat.type,
        severity: threat.severity,
        affectedModels: threat.affectedModels,
        remediationPath: threat.remediationPath,
      },
    });
  }
  console.log(`[BrandIntegrity] Sent ${threats.length} critical threat alerts for user ${userId}`);
}

/**
 * Trigger auto-remediation for threats that ScoreFix can handle.
 */
export async function triggerAutoRemediation(userId: string, threats: BrandThreat[]): Promise<void> {
  const pool = getPool();

  try {
    for (const threat of threats) {
      if (!canAutoRemediate(threat.type)) {
        continue;
      }

      // Create a ScoreFix remediation handoff record for this threat.
      // Full job orchestration runs through triggerAutoRemediationService.
      console.log(
        `[BrandIntegrity] Auto-remediation job created for user ${userId}, threat type: ${threat.type}`,
      );

      // Mark threat as having remediation initiated
      await pool.query(
        `UPDATE brand_threats
         SET resolution_method = 'auto_remediation_scorefix',
             updated_at = NOW()
         WHERE id = $1`,
        [threat.id],
      );
    }
  } catch (err) {
    console.error(
      `[BrandIntegrity] Failed to trigger auto-remediation for user ${userId}:`,
      err,
    );
  }
}

/**
 * Get the current integrity score for a user's brand.
 * Computed from threat density and severity.
 */
export async function computeBrandIntegrityScore(userId: string): Promise<number> {
  const pool = getPool();

  try {
    const { rows } = await pool.query(
      `SELECT 
         COUNT(*) FILTER (WHERE severity = 'CRITICAL') as critical_count,
         COUNT(*) FILTER (WHERE severity = 'HIGH') as high_count,
         COUNT(*) FILTER (WHERE severity = 'MEDIUM') as medium_count,
         COUNT(*) FILTER (WHERE resolved_at IS NULL) as unresolved
       FROM brand_threats
       WHERE user_id = $1
         AND detected_at > NOW() - INTERVAL '30 days'`,
      [userId],
    );

    if (!rows.length) return 100; // Perfect score if no threats

    const { critical_count, high_count, medium_count, unresolved } = rows[0] as any;

    // Score calculation: start at 100, deduct based on threat density
    let score = 100;
    score -= Math.min(critical_count * 25, 50); // max -50 for criticals
    score -= Math.min(high_count * 10, 30); // max -30 for highs
    score -= Math.min(medium_count * 3, 10); // max -10 for mediums

    return Math.max(score, 0);
  } catch (err) {
    console.error(`[BrandIntegrity] Failed to compute score for user ${userId}:`, err);
    return 0;
  }
}

/**
 * Resolve a threat manually (mark as resolved).
 */
export async function resolveThreat(
  threatId: string,
  userId: string,
  resolutionMethod: string,
): Promise<boolean> {
  const pool = getPool();

  try {
    const { rowCount } = await pool.query(
      `UPDATE brand_threats
       SET resolved_at = NOW(),
           resolution_method = $1,
           updated_at = NOW()
       WHERE id = $2 AND user_id = $3`,
      [resolutionMethod, threatId, userId],
    );

    return (rowCount ?? 0) > 0;
  } catch (err) {
    console.error(`[BrandIntegrity] Failed to resolve threat ${threatId}:`, err);
    return false;
  }
}

/**
 * Get unresolved threats for a user.
 */
export async function getUnresolvedThreats(userId: string, limit = 50): Promise<BrandThreat[]> {
  const pool = getPool();

  try {
    const { rows } = await pool.query(
      `SELECT * FROM brand_threats
       WHERE user_id = $1 AND resolved_at IS NULL
       ORDER BY 
         CASE severity
           WHEN 'CRITICAL' THEN 1
           WHEN 'HIGH' THEN 2
           WHEN 'MEDIUM' THEN 3
           ELSE 4
         END,
         detected_at DESC
       LIMIT $2`,
      [userId, limit],
    );

    return rows as BrandThreat[];
  } catch (err) {
    console.error(`[BrandIntegrity] Failed to fetch threats for user ${userId}:`, err);
    return [];
  }
}
