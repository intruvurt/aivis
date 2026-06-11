/**
 * Brand Integrity Monitor Agent
 *
 * Runs continuous threat detection across citation systems, AI answers,
 * entity drift, hallucinations, and competitive displacement.
 *
 * Executes in parallel:
 * - Citation presence validation (should we be cited?)
 * - Misattribution detection (are we cited but under wrong name?)
 * - Entity drift measurement (score decay detection)
 * - Competitor displacement scanning (who took our slots?)
 * - Hallucination detection (false claims about us)
 * - Mention sentiment analysis (brand reputation)
 */

import { randomUUID } from 'crypto';
import { getPool } from '../../services/postgresql.js';
import {
  classifyThreatSeverity,
  estimateThreatImpact,
  canAutoRemediate,
  buildRemediationPath,
} from './threatClassifier.js';
import {
  getCanonicalFacts,
  measureAnswerDrift,
  filterHighQualityFacts,
} from './factsRegistry.js';
import { shouldSchedulePreemptiveAudit, forecastScoreDecay } from '../../services/decayForecaster.js';
import type {
  BrandConfig,
  BrandThreat,
  IntegrityReport,
} from '../../../../shared/types.js';

export class BrandIntegrityMonitorAgent {
  async runCycle(userId: string, brandConfig: BrandConfig): Promise<IntegrityReport> {
    console.log(`[BrandIntegrity] Starting monitoring cycle for user ${userId}`);

    try {
      // Run all detection methods in parallel
      const [
        citationPresence,
        misattributions,
        entityDrift,
        competitorDisplacement,
        hallucinationEvents,
        mentionSentiment,
      ] = await Promise.all([
        this.checkCitationPresence(brandConfig),
        this.detectMisattribution(brandConfig),
        this.measureEntityDrift(brandConfig),
        this.detectCompetitorDisplacement(brandConfig),
        this.scanForHallucinations(brandConfig),
        this.analyzeMentionSentiment(brandConfig),
      ]);

      // Combine all detected threats
      const allThreats = [
        ...citationPresence,
        ...misattributions,
        ...entityDrift,
        ...competitorDisplacement,
        ...hallucinationEvents,
        ...mentionSentiment,
      ].filter((threat): threat is Required<Pick<Partial<BrandThreat>, 'type' | 'affectedModels'>> & Partial<BrandThreat> =>
        !!threat.type && !!threat.affectedModels
      );

      // Classify severity and estimate impact for each threat
      const classifiedThreats: BrandThreat[] = allThreats.map((threat) => {
        const severity = classifyThreatSeverity(threat as BrandThreat);
        const estimatedImpact = estimateThreatImpact({
          type: threat.type,
          affectedModels: threat.affectedModels || [],
          evidenceCount: 1,
        });
        const autoRemediable = canAutoRemediate(threat.type);
        const remediationPath = buildRemediationPath({
          ...threat,
          severity,
          estimatedImpact,
          autoRemediable,
          id: threat.id || randomUUID(),
          bragId: threat.bragId || '',
          detectedAt: new Date().toISOString(),
        } as BrandThreat);

        return {
          id: threat.id || randomUUID(),
          type: threat.type,
          severity,
          evidence: threat.evidence || '',
          affectedModels: threat.affectedModels || [],
          remediationPath,
          estimatedImpact,
          autoRemediable,
          bragId: threat.bragId || '',
          detectedAt: new Date().toISOString(),
        };
      });

      // Persist threats to ledger
      await this.persistToLedger(userId, classifiedThreats);

      // Trigger alerts for critical threats
      const critical = classifiedThreats.filter((t) => t.severity === 'CRITICAL');
      if (critical.length > 0) {
        await this.triggerAlerts(userId, critical);
      }

      console.log(
        `[BrandIntegrity] Cycle complete for user ${userId}. Detected ${classifiedThreats.length} threats.`,
      );

      return {
        threats: classifiedThreats,
        timestamp: new Date().toISOString(),
      };
    } catch (err) {
      console.error(`[BrandIntegrity] Cycle failed for user ${userId}:`, err);
      throw err;
    }
  }

  /**
   * Check if your brand should be cited but is not.
   * Queries citation_results for answers that don't cite you.
   */
  private async checkCitationPresence(config: BrandConfig): Promise<Partial<BrandThreat>[]> {
    const pool = getPool();

    try {
      const { rows } = await pool.query(
        `SELECT cr.query, cr.answer_text, cr.model
         FROM citation_results cr
         WHERE cr.user_id = $1
           AND cr.answer_text ILIKE ANY($2)
           AND NOT (cr.cited_urls @> $3::jsonb)
           AND cr.created_at > NOW() - INTERVAL '24 hours'
         LIMIT 20`,
        [config.userId, config.brandTerms.map((t) => `%${t}%`), JSON.stringify([config.canonicalUrl])],
      );

      return rows.map((r: any) => ({
        type: 'CITATION_ABSENCE',
        evidence: r.answer_text.slice(0, 500),
        affectedModels: [r.model],
      }));
    } catch (err) {
      console.error('[BrandIntegrity] Citation presence check failed:', err);
      return [];
    }
  }

  /**
   * Detect when your content is cited but attributed to a competitor.
   */
  private async detectMisattribution(config: BrandConfig): Promise<Partial<BrandThreat>[]> {
    const pool = getPool();

    try {
      const { rows } = await pool.query(
        `SELECT cr.query, cr.answer_text, cr.cited_urls, cr.model
         FROM citation_results cr
         WHERE cr.user_id = $1
           AND cr.answer_text ILIKE ANY($2)
           AND NOT (cr.cited_urls @> $3::jsonb)
           AND cr.created_at > NOW() - INTERVAL '24 hours'
         LIMIT 20`,
        [config.userId, config.brandTerms.map((t) => `%${t}%`), JSON.stringify([config.canonicalUrl])],
      );

      return rows.map((r: any) => ({
        type: 'MISATTRIBUTION',
        severity: 'CRITICAL',
        evidence: r.answer_text.slice(0, 300),
        affectedModels: [r.model],
        citedInstead: r.cited_urls,
      }));
    } catch (err) {
      console.error('[BrandIntegrity] Misattribution detection failed:', err);
      return [];
    }
  }

  /**
   * Detect score/presence decay between audit cycles.
   * Integrates with decayForecaster to surface proactive decay alerts
   * when a projected score drop exceeds 10 points within 7 days.
   */
  private async measureEntityDrift(config: BrandConfig): Promise<Partial<BrandThreat>[]> {
    const pool = getPool();
    const threats: Partial<BrandThreat>[] = [];

    try {
      const { rows } = await pool.query(
        `SELECT vs.visibility_score as score, vs.citations_found, vs.created_at
         FROM visibility_snapshots vs
         WHERE vs.user_id = $1
         ORDER BY vs.created_at DESC
         LIMIT 10`,
        [config.userId],
      );

      if (rows.length >= 2) {
        const current = rows[0];
        const previous = rows[1];
        const scoreDelta = current.score - previous.score;

        if (scoreDelta < -5) {
          threats.push({
            type: 'ENTITY_DRIFT',
            severity: scoreDelta < -15 ? 'CRITICAL' : 'HIGH',
            evidence: `Score dropped from ${previous.score} to ${current.score} (Δ${scoreDelta})`,
            affectedModels: ['all'],
          });
        }
      }
    } catch (err) {
      console.error('[BrandIntegrity] Entity drift measurement failed:', err);
    }

    // ── Proactive decay forecast integration ──────────────────────────────
    // Resolve entity_id from the brand config domain, then check if a
    // preemptive audit is warranted based on the exponential decay forecast.
    try {
      const { rows: entityRows } = await pool.query<{ entity_id: string | null }>(
        `SELECT entity_id FROM audits WHERE user_id = $1 AND entity_id IS NOT NULL ORDER BY created_at DESC LIMIT 1`,
        [config.userId],
      );
      const entityId = entityRows[0]?.entity_id ?? null;

      if (entityId) {
        // Check if forecast predicts >10 pt drop in 7 days
        const preemptiveNeeded = await shouldSchedulePreemptiveAudit(entityId, 10, 7).catch(() => false);

        if (preemptiveNeeded) {
          // Get the 14-day forecast for the alert message
          const forecastDate14d = new Date();
          forecastDate14d.setDate(forecastDate14d.getDate() + 14);
          const forecast14d = await forecastScoreDecay(
            entityId,
            forecastDate14d.toISOString().split('T')[0],
          ).catch(() => null);

          const { rows: currentScoreRows } = await pool.query<{ visibility_score: number | null }>(
            `SELECT visibility_score FROM audits WHERE entity_id = $1 ORDER BY created_at DESC LIMIT 1`,
            [entityId],
          );
          const currentScore = Number(currentScoreRows[0]?.visibility_score ?? 0);
          const predictedDrop = forecast14d
            ? Math.round(currentScore - forecast14d.predicted_score)
            : null;

          const evidenceMsg = predictedDrop != null && predictedDrop > 0
            ? `Projected ${predictedDrop}-point score drop in 14 days based on citation decay trajectory` +
              (forecast14d ? ` (confidence: ${Math.round(forecast14d.confidence * 100)}%)` : '')
            : 'Preemptive audit recommended: decay trajectory detected';

          threats.push({
            type: 'ENTITY_DRIFT',
            severity: predictedDrop != null && predictedDrop >= 18 ? 'HIGH' : 'MEDIUM',
            evidence: evidenceMsg,
            affectedModels: ['all'],
          });
        }
      }
    } catch (err) {
      // Forecast integration is best-effort — never block the monitor cycle
      console.warn('[BrandIntegrity] Decay forecast integration failed:', err instanceof Error ? err.message : String(err));
    }

    return threats;
  }

  /**
   * Detect competitor displacement, when competitors gain slots you previously held.
   */
  private async detectCompetitorDisplacement(
    config: BrandConfig,
  ): Promise<Partial<BrandThreat>[]> {
    const pool = getPool();

    try {
      const { rows } = await pool.query(
        `SELECT ct.competitor_domain, COUNT(*) as slot_count
         FROM competitor_tracking ct
         WHERE ct.user_id = $1
           AND ct.detected_at > NOW() - INTERVAL '7 days'
         GROUP BY ct.competitor_domain
         ORDER BY slot_count DESC
         LIMIT 5`,
        [config.userId],
      );

      return rows.map((r: any) => ({
        type: 'COMPETITOR_DISPLACEMENT',
        evidence: `${r.competitor_domain} detected in ${r.slot_count} citation contexts`,
        affectedModels: ['multi-model'],
      }));
    } catch (err) {
      console.error('[BrandIntegrity] Competitor displacement detection failed:', err);
      return [];
    }
  }

  /**
   * Scan for hallucinations, AI systems making false claims about your brand.
   */
  private async scanForHallucinations(config: BrandConfig): Promise<Partial<BrandThreat>[]> {
    const pool = getPool();

    try {
      // Fetch recent AI answers about your brand
      const { rows } = await pool.query(
        `SELECT cpl.prompt, cpl.answer, cpl.model, cpl.run_id
         FROM citation_prompt_ledger cpl
         WHERE cpl.user_id = $1
           AND cpl.created_at > NOW() - INTERVAL '6 hours'
         LIMIT 20`,
        [config.userId],
      );

      if (rows.length === 0) return [];

      // Get canonical facts for drift detection
      const facts = filterHighQualityFacts(await getCanonicalFacts(config.userId));
      if (facts.length === 0) return [];

      const hallucinations: Partial<BrandThreat>[] = [];

      for (const answer of rows) {
        const drift = await measureAnswerDrift(answer.answer, facts);

        if (drift.score > 0.3) {
          hallucinations.push({
            type: 'HALLUCINATION',
            severity: drift.score > 0.7 ? 'CRITICAL' : 'HIGH',
            evidence: drift.claims.join(' | ').slice(0, 300),
            affectedModels: [answer.model],
          });
        }
      }

      return hallucinations;
    } catch (err) {
      console.error('[BrandIntegrity] Hallucination scan failed:', err);
      return [];
    }
  }

  /**
   * Analyze sentiment of brand mentions across all tracked sources.
   * Current implementation returns no sentiment threats when no
   * deterministic sentiment source is configured.
   */
  private async analyzeMentionSentiment(config: BrandConfig): Promise<Partial<BrandThreat>[]> {
    // Sentiment analysis integration is intentionally disabled until
    // deterministic mention sentiment sources are available.
    return [];
  }

  /**
   * Persist detected threats to the brand_threats ledger.
   */
  private async persistToLedger(
    userId: string,
    threats: (Partial<BrandThreat> & { severity: string; estimatedImpact: number; autoRemediable: boolean; remediationPath: string })[],
  ): Promise<void> {
    const pool = getPool();

    if (threats.length === 0) return;

    try {
      for (const threat of threats) {
        await pool.query(
          `INSERT INTO brand_threats
           (user_id, type, severity, evidence, affected_models, remediation_path,
            estimated_impact, auto_remediable, brag_id, detected_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())`,
          [
            userId,
            threat.type,
            threat.severity,
            threat.evidence || null,
            threat.affectedModels || [],
            threat.remediationPath || null,
            threat.estimatedImpact || 0,
            threat.autoRemediable || false,
            threat.bragId || null,
          ],
        );
      }
    } catch (err) {
      console.error('[BrandIntegrity] Failed to persist threats:', err);
      throw err;
    }
  }

  /**
   * Trigger alert notifications for critical threats.
   */
  private async triggerAlerts(
    userId: string,
    threats: (Partial<BrandThreat> & { severity: string })[],
  ): Promise<void> {
    // Alerts are currently surfaced through server logs.
    console.log(`[BrandIntegrity] CRITICAL alert for user ${userId}: ${threats.length} threats`);
  }
}
