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

let loopRunning = false;
let loopIntervalId: ReturnType<typeof setInterval> | null = null;

type BrandIntegrityLoopRow = {
  id: string;
  email: string | null;
  tier: string;
  canonical_facts: CanonicalFact[] | null;
  last_report: unknown;
  next_check_at: string;
};

function buildBrandConfigFromRow(userRow: BrandIntegrityLoopRow): BrandConfig | null {
  const canonicalFacts = Array.isArray(userRow.canonical_facts) ? userRow.canonical_facts : [];
  const canonicalUrl = canonicalFacts.find((fact) => typeof fact?.sourceUrl === 'string' && fact.sourceUrl.trim().length > 0)?.sourceUrl?.trim() || '';

  const brandTerms = new Set<string>();

  const emailPrefix = String(userRow.email || '').split('@')[0]?.trim();
  if (emailPrefix) {
    brandTerms.add(emailPrefix);
  }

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

      // Fetch all Signal+ tier users with brand integrity monitoring enabled
      const { rows: userRows } = await pool.query(
        `SELECT u.id, u.email, u.tier, bic.canonical_facts,
                bic.last_report, bic.next_check_at
         FROM users u
         JOIN brand_integrity_configs bic ON bic.user_id = u.id
         WHERE u.tier IN ('signal', 'agency', 'scorefix')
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

        try {
          const config = buildBrandConfigFromRow(userRow);
          if (!config) {
            console.warn(
              `[BrandIntegrity] Missing canonical facts or source URL for user ${userId}, skipping monitoring cycle`,
            );

            await pool.query(
              `UPDATE brand_integrity_configs
               SET next_check_at = NOW() + INTERVAL '1 hour',
                   updated_at = NOW()
               WHERE user_id = $1`,
              [userId],
            );
            continue;
          }

          // Run monitoring cycle
          const agent = new BrandIntegrityMonitorAgent();
          const report = await agent.runCycle(userId, config);

          // Phase 4: Check decay forecast for preemptive audit trigger
          try {
            const { checkAndTriggerPreemptiveAudit } = await import('./decayForecaster.js');
            const { resolveEntity } = await import('./entityService.js');

            // Extract domain from canonical URL and resolve entity
            let urlObj: URL;
            try {
              urlObj = new URL(config.canonicalUrl);
            } catch {
              console.warn(`[BrandIntegrity] Invalid canonical URL: ${config.canonicalUrl}`);
              throw new Error('Invalid canonical URL');
            }

            const domain = urlObj.hostname || '';
            if (!domain) {
              console.warn(`[BrandIntegrity] Cannot extract domain from: ${config.canonicalUrl}`);
              throw new Error('Cannot extract domain from URL');
            }

            // Resolve entity using domain (ensures consistent ent-{domain} ID)
            const entityId = await resolveEntity(userId, domain);

            const shouldTrigger = await checkAndTriggerPreemptiveAudit(entityId);
            if (shouldTrigger && shouldTrigger.triggered) {
              console.log(
                `[BrandIntegrity] Phase 4 Decay Alert: Preemptive audit triggered for ${entityId} (${config.canonicalUrl}): ${shouldTrigger.reason}`,
              );
              // Insert decay alert into notifications for user visibility
              await pool.query(
                `INSERT INTO notifications (user_id, type, payload, priority, created_at)
                 VALUES ($1, $2, $3, $4, NOW())`,
                [
                  userId,
                  'BRAND_DECAY_FORECAST',
                  JSON.stringify({
                    url: config.canonicalUrl,
                    entityId,
                    message: shouldTrigger.reason,
                    actionRequired: 'Review preemptive audit results',
                    timestamp: new Date().toISOString(),
                  }),
                  'high',
                ],
              );
            }
          } catch (decayErr) {
            console.warn(`[BrandIntegrity] Phase 4 decay check failed for user ${userId}:`, decayErr);
          }

          // Extract critical threats
          const critical = report.threats.filter((t) => t.severity === 'CRITICAL');
          if (critical.length > 0) {
            await escalateCriticalThreats(userId, critical);
          }

          // Auto-remediate where possible
          const autoFix = report.threats.filter((t) => t.autoRemediable);
          if (autoFix.length > 0) {
            console.log(
              `[BrandIntegrity] Triggering auto-remediation for ${autoFix.length} threats for user ${userId}`,
            );
            await triggerAutoRemediation(userId, autoFix);
          }

          // Update next check time based on threat level
          const checkInterval = critical.length > 0 ? '15 minutes' : '1 hour';
          await pool.query(
            `UPDATE brand_integrity_configs
             SET next_check_at = NOW() + $1::interval,
                 last_report = $2,
                 updated_at = NOW()
             WHERE user_id = $3`,
            [checkInterval, JSON.stringify(report), userId],
          );
        } catch (userErr) {
          console.error(`[BrandIntegrity] Cycle failed for user ${userId}:`, userErr);
          // Continue to next user instead of crashing the loop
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
  const pool = getPool();

  try {
    // Insert into notifications table (already in schema)
    for (const threat of threats) {
      await pool.query(
        `INSERT INTO notifications (user_id, type, payload, priority, created_at)
         VALUES ($1, $2, $3, $4, NOW())`,
        [
          userId,
          'BRAND_INTEGRITY_CRITICAL',
          JSON.stringify({
            threat: threat.type,
            severity: threat.severity,
            evidence: threat.evidence,
            remediationPath: threat.remediationPath,
            timestamp: new Date().toISOString(),
          }),
          'urgent',
        ],
      );
    }

    console.log(
      `[BrandIntegrity] Escalated ${threats.length} critical threats for user ${userId}`,
    );
  } catch (err) {
    console.error(
      `[BrandIntegrity] Failed to escalate threats for user ${userId}:`,
      err,
    );
  }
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
