import { getPool } from './postgresql.js';
import { computeContentHash } from './securityAuditService.js';
import { normalizeTrackedUrl } from '../utils/normalizeUrl.js';
import { checkAuditMilestones, checkScoreImprovementMilestone } from './milestoneService.js';
import { ensureWorkspaceProjectForUrl } from './workspaceProjectService.js';
import { logWorkspaceActivity } from './workspaceActivityService.js';
import type { ContradictionReport, GeoSignalProfile } from '@aivis/shared-types';
import { trackScoreImprovement } from './benchmarkService.js';
import { generateDatasetEntriesFromAudit } from './datasetPipeline.js';
import { computeGoogleSchemaComplianceFromResult } from './schemaComplianceService.js';
import { persistEntityDiscoveryRun } from './entityDiscoveryPersistenceService.js';
import { deriveAuditLifecycle, toAuditStorageStatus } from './auditLifecycle.js';

function extractExecutionClass(result: Record<string, unknown>): string | null {
  const integrity = result.analysis_integrity;
  if (!integrity || typeof integrity !== 'object') return null;
  const executionClass = (integrity as Record<string, unknown>).execution_class;
  return typeof executionClass === 'string' ? executionClass : null;
}

function extractGeoSignalProfile(result: Record<string, unknown>): GeoSignalProfile | null {
  const geo = result.geo_signal_profile;
  return geo && typeof geo === 'object' ? geo as GeoSignalProfile : null;
}

function extractContradictionReport(result: Record<string, unknown>): ContradictionReport | null {
  const contradictions = result.contradiction_report;
  return contradictions && typeof contradictions === 'object' ? contradictions as ContradictionReport : null;
}

function extractGoogleAiOptimizationChecklist(result: Record<string, unknown>): Record<string, unknown> | null {
  const checklist = result.google_ai_optimization_checklist;
  return checklist && typeof checklist === 'object' ? checklist as Record<string, unknown> : null;
}

export interface AuditQueryContext {
  query_slug: string;
  query_intent: string;
  query_priority: 'high' | 'normal';
}

export async function persistAuditRecord(args: {
  userId: string;
  workspaceId?: string | null;
  url: string;
  visibilityScore: number;
  result: Record<string, unknown>;
  queryContext?: AuditQueryContext | null;
  tierAtAnalysis?: string | null;
  createdAt?: Date;
}): Promise<string> {
  const pool = getPool();
  const enrichedResult: Record<string, unknown> = {
    ...args.result,
    ...(args.queryContext ? { query_context: args.queryContext } : {}),
    google_schema_compliance: computeGoogleSchemaComplianceFromResult(args.result),
  };
  const lifecycle = deriveAuditLifecycle(enrichedResult);
  enrichedResult.audit_lifecycle = lifecycle;
  const normalizedUrl = normalizeTrackedUrl(args.url);
  const createdAt = args.createdAt || new Date();
  const lineageResult = await pool.query(
    `SELECT id, run_group_id
       FROM audits
      WHERE user_id = $1
        AND workspace_id IS NOT DISTINCT FROM $2
        AND COALESCE(normalized_url, url) = $3
      ORDER BY created_at DESC
      LIMIT 1`,
    [args.userId, args.workspaceId || null, normalizedUrl],
  );
  const priorRunId = lineageResult.rows[0]?.id ? String(lineageResult.rows[0].id) : null;
  const runGroupId = lineageResult.rows[0]?.run_group_id ? String(lineageResult.rows[0].run_group_id) : null;
  const snapshotKind = priorRunId ? 'delta' : 'snapshot';
  const executionClass = extractExecutionClass(enrichedResult);
  const geoSignalProfile = extractGeoSignalProfile(enrichedResult);
  const contradictionReport = extractContradictionReport(enrichedResult);
  const googleAiOptimizationChecklist = extractGoogleAiOptimizationChecklist(enrichedResult);
  const projectId = args.workspaceId ? await ensureWorkspaceProjectForUrl(args.workspaceId, args.url) : null;

  const entityDiscovery = enrichedResult.entity_discovery;
  const identityGraph = entityDiscovery && typeof entityDiscovery === 'object'
    ? (entityDiscovery as Record<string, unknown>).identityGraph
    : null;
  const discoverySignals = entityDiscovery && typeof entityDiscovery === 'object'
    ? (entityDiscovery as Record<string, unknown>).discoverySignals
    : null;

  // --- Step 1: Insert the audit row with content hash (CRITICAL - must not be blocked by snapshot logic) ---
  const contentHash = computeContentHash(enrichedResult);
  let auditInsertRows: Array<{ id: string }>;
  try {
    const auditInsert = await pool.query(
      `INSERT INTO audits (
         user_id, workspace_id, url, normalized_url, run_group_id, prior_run_id,
         snapshot_kind, tier_at_analysis, visibility_score, google_ai_optimization_checklist, result, content_hash, status, created_at
       )
       VALUES ($1, $2, $3, $4, COALESCE($5, gen_random_uuid()), $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING id`,
      [
        args.userId,
        args.workspaceId || null,
        args.url,
        normalizedUrl,
        runGroupId,
        priorRunId,
        snapshotKind,
        args.tierAtAnalysis || null,
        args.visibilityScore,
        googleAiOptimizationChecklist ? JSON.stringify(googleAiOptimizationChecklist) : null,
        JSON.stringify(enrichedResult),
        contentHash,
        toAuditStorageStatus(lifecycle),
        createdAt.toISOString(),
      ]
    );
    auditInsertRows = auditInsert.rows;
  } catch (insertErr: any) {
    // 42703 = undefined_column: a required column is missing (migration not yet applied).
    // Fall back to minimal known-safe column set so audits are always persisted.
    if (insertErr?.code === '42703') {
      console.warn('[persistAudit] Full insert failed (missing column), retrying with minimal columns:', insertErr.message);
      const fallback = await pool.query(
        `INSERT INTO audits (user_id, url, normalized_url, run_group_id, prior_run_id, snapshot_kind, visibility_score, result, status, created_at)
         VALUES ($1, $2, $3, COALESCE($4, gen_random_uuid()), $5, $6, $7, $8, $9, $10)
         RETURNING id`,
        [
          args.userId,
          args.url,
          normalizedUrl,
          runGroupId,
          priorRunId,
          snapshotKind,
          args.visibilityScore,
          JSON.stringify(enrichedResult),
          toAuditStorageStatus(lifecycle),
          createdAt.toISOString(),
        ]
      );
      auditInsertRows = fallback.rows;
    } else {
      throw insertErr;
    }
  }
  const auditId = String(auditInsertRows[0]?.id || '');
  if (!auditId) {
    throw new Error('Audit insert did not return an id');
  }

  // --- Step 2: Insert snapshot (non-critical - must not prevent audit_id from being returned) ---
  try {
    let priorRunId: string | null = null;
    try {
      const priorRunQuery = await pool.query(
        `SELECT audit_id
         FROM audit_score_snapshots
         WHERE user_id = $1
           AND workspace_id IS NOT DISTINCT FROM $2
           AND normalized_url = $3
         ORDER BY created_at DESC
         LIMIT 1`,
        [args.userId, args.workspaceId || null, normalizedUrl]
      );
      priorRunId = priorRunQuery.rows[0]?.audit_id ? String(priorRunQuery.rows[0].audit_id) : null;
    } catch (priorErr: any) {
      console.warn('[persistAudit] Prior-run lookup failed (non-fatal):', priorErr?.message);
    }

    await pool.query(
      `INSERT INTO audit_score_snapshots (
         audit_id, prior_run_id, user_id, workspace_id, url, normalized_url,
         visibility_score, execution_class, information_gain, contradiction_status,
         blocker_count, geo_signal_profile, contradiction_report, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        auditId,
        priorRunId,
        args.userId,
        args.workspaceId || null,
        args.url,
        normalizedUrl,
        args.visibilityScore,
        executionClass,
        geoSignalProfile?.information_gain || null,
        contradictionReport?.status || null,
        Number(contradictionReport?.blocker_count || 0),
        geoSignalProfile ? JSON.stringify(geoSignalProfile) : null,
        contradictionReport ? JSON.stringify(contradictionReport) : null,
        createdAt.toISOString(),
      ]
    );
  } catch (snapErr: any) {
    console.warn('[persistAudit] Snapshot insert failed (non-fatal, audit row saved):', snapErr?.message);
  }

  if (projectId) {
    try {
      await pool.query(
        `INSERT INTO v1_audits (project_id, score, delta, status, created_at, updated_at)
         VALUES ($1, $2, 0, 'completed', $3, $3)`,
        [projectId, args.visibilityScore, createdAt.toISOString()]
      );
    } catch (v1Err: any) {
      console.warn('[persistAudit] v1_audits mirror insert failed (non-fatal):', v1Err?.message);
    }
  }

  // --- Step 3: Check milestones in background (non-critical) ---
  try {
    checkAuditMilestones(args.userId).catch((err: unknown) => {
      console.warn('[persistAudit] checkAuditMilestones non-critical error:', (err as any)?.message || err);
    });

    // Score improvement check: compare to prior audit for same URL
    const priorScoreRes = await pool.query(
      `SELECT visibility_score FROM audits
       WHERE user_id = $1 AND workspace_id IS NOT DISTINCT FROM $4 AND url = $2 AND id != $3
       ORDER BY created_at DESC LIMIT 1`,
      [args.userId, args.url, auditId, args.workspaceId || null],
    );
    if (priorScoreRes.rows.length > 0) {
      const prevScore = Number(priorScoreRes.rows[0].visibility_score || 0);
      checkScoreImprovementMilestone(args.userId, prevScore, args.visibilityScore).catch((err: unknown) => {
        console.warn('[persistAudit] checkScoreImprovementMilestone non-critical error:', (err as any)?.message || err);
      });
    }

    // Track benchmark score improvements (public proof data)
    trackScoreImprovement(args.userId, args.url, auditId, args.visibilityScore).catch((err: unknown) => {
      console.warn('[persistAudit] trackScoreImprovement non-critical error:', (err as any)?.message || err);
    });
  } catch (err: unknown) {
    // Milestones are non-critical; log but do not rethrow
    console.warn('[persistAudit] Milestone block unexpected error:', (err as any)?.message || err);
  }

  if (args.workspaceId) {
    try {
      await logWorkspaceActivity({
        workspaceId: args.workspaceId,
        userId: args.userId,
        type: 'audit.completed',
        metadata: {
          auditId,
          projectId,
          url: args.url,
          visibilityScore: args.visibilityScore,
          tierAtAnalysis: args.tierAtAnalysis || null,
        },
      });
    } catch (activityErr: any) {
      console.warn('[persistAudit] workspace activity insert failed (non-fatal):', activityErr?.message);
    }
  }

  try {
    await generateDatasetEntriesFromAudit({
      userId: args.userId,
      auditId,
      url: args.url,
      result: enrichedResult,
    });
  } catch (datasetErr: any) {
    if (datasetErr?.code === '42P01') {
      console.info('[persistAudit] dataset generation skipped (table unavailable):', datasetErr?.message);
    } else {
      console.warn('[persistAudit] dataset generation failed (non-fatal):', datasetErr?.message);
    }
  }

  try {
    if (identityGraph && typeof identityGraph === 'object') {
      const graph = identityGraph as Record<string, unknown>;
      const signals = discoverySignals && typeof discoverySignals === 'object'
        ? (discoverySignals as Record<string, unknown>)
        : {};
      const parsedDomain = (() => {
        try {
          return new URL(args.url).hostname.replace(/^www\./i, '');
        } catch {
          return args.url;
        }
      })();

      await persistEntityDiscoveryRun({
        auditId,
        domain: parsedDomain,
        entityName: String(graph.entityName || ''),
        entityType: String(graph.entityType || 'unknown'),
        industry: String(graph.industry || 'General'),
        niche: String(graph.niche || ''),
        audience: Array.isArray(graph.audience) ? graph.audience.map((v) => String(v)) : [],
        serviceCategories: Array.isArray(graph.serviceCategories) ? graph.serviceCategories.map((v) => String(v)) : [],
        confidenceScore: Number(graph.confidenceScore || 0),
        evidenceSources: {
          sources: Array.isArray(signals.evidenceSources) ? signals.evidenceSources : [],
        },
        schemaSignals: (signals.schemaSignals && typeof signals.schemaSignals === 'object')
          ? (signals.schemaSignals as Record<string, unknown>)
          : {},
        contentSignals: (signals.contentSignals && typeof signals.contentSignals === 'object')
          ? (signals.contentSignals as Record<string, unknown>)
          : {},
        navigationSignals: (signals.navigationSignals && typeof signals.navigationSignals === 'object')
          ? (signals.navigationSignals as Record<string, unknown>)
          : {},
      });
    }
  } catch (entityDiscoveryErr: any) {
    console.warn('[persistAudit] entity discovery artifact persistence failed (non-fatal):', entityDiscoveryErr?.message);
  }

  // Phase 4: Populate score_trends for decay forecasting
  try {
    const { resolveEntity } = await import('./entityService.js');
    const urlObj = new URL(args.url);
    const domain = urlObj.hostname || '';

    if (!domain) {
      console.warn('[Phase 4] Cannot resolve entity from URL:', args.url);
    } else {
      // Resolve entity for this domain (creates if doesn't exist)
      const entityId = await resolveEntity(args.userId, domain);

      const categoryScores = (enrichedResult.category_scores || {}) as Record<string, number>;
      const trendDate = createdAt.toISOString().split('T')[0];
      const trendScore = Math.round(args.visibilityScore);
      const trendCategoryScores = JSON.stringify(categoryScores);

      const trendUpdate = await pool.query(
        `UPDATE score_trends
         SET score_0_100 = $3,
             category_scores = $4::jsonb,
             trend_basis = 'audit'
         WHERE entity_id = $1
           AND date = $2
           AND trend_basis = 'audit'`,
        [entityId, trendDate, trendScore, trendCategoryScores],
      );

      if ((trendUpdate.rowCount ?? 0) === 0) {
        await pool.query(
          `INSERT INTO score_trends (entity_id, date, score_0_100, category_scores, trend_basis, created_at)
           VALUES ($1, $2, $3, $4::jsonb, 'audit', $5)`,
          [entityId, trendDate, trendScore, trendCategoryScores, createdAt.toISOString()],
        );
      }

      // Phase 4: Generate and persist decay forecast for this entity
      const { forecastEntityScore, persistForecast, checkAndTriggerPreemptiveAudit } = await import(
        './decayForecaster.js'
      );
      const forecast = await forecastEntityScore(entityId, 30);
      if (forecast) {
        await persistForecast(forecast);
        // Check if preemptive audit should be triggered (>10pt drop in 7 days)
        const shouldTrigger = await checkAndTriggerPreemptiveAudit(entityId);
        if (shouldTrigger && shouldTrigger.triggered) {
          console.log(`[Phase 4] Preemptive audit scheduled for ${entityId} (${domain}): ${shouldTrigger.reason}`);
        }
      }
    }
  } catch (decayErr: any) {
    console.warn('[Phase 4] Decay forecasting failed (non-fatal):', decayErr?.message);
  }

  return auditId;
}

/** Persist asynchronous evidence added after the initial audit row is created. */
export async function mergeAuditResultFields(
  auditId: string,
  fields: Record<string, unknown>,
): Promise<void> {
  if (!auditId || Object.keys(fields).length === 0) return;

  const pool = getPool();
  const lifecycle = deriveAuditLifecycle(fields);
  await pool.query(
    `UPDATE audits
        SET result = COALESCE(result, '{}'::jsonb) || $2::jsonb,
            status = $3,
            updated_at = NOW()
      WHERE id = $1`,
    [auditId, JSON.stringify(fields), toAuditStorageStatus(lifecycle)],
  );
}
