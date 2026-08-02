/**
 * PR Worker - BullMQ worker that creates GitHub pull requests from generated fixes.
 * Uses the GitHub App service for authenticated PR creation.
 */
import { Worker } from 'bullmq';
import crypto from 'node:crypto';
import { getBullMQConnection } from '../infra/queues/connection.js';
import { getPool } from '../services/postgresql.js';
import { createPRViaApp, isGitHubAppConfigured } from '../services/githubAppService.js';
import {
  claimWorkerExecution,
  completeWorkerExecution,
  failWorkerExecution,
  computeDeterministicHash,
} from '../services/controlPlane.js';
import { supervisorIntercept } from '../services/executionContract.js';
import type { PRJobData } from '../infra/queues/prQueue.js';

let workerInstance: Worker<PRJobData> | null = null;

async function processPRJob(data: PRJobData): Promise<void> {
  const pool = getPool();
  const ownership = await pool.query(
    `SELECT f.id
       FROM v1_fixes f
       JOIN v1_issues i ON i.id = f.issue_id
       JOIN v1_audits va ON va.id = i.audit_id
       JOIN v1_projects p ON p.id = va.project_id
      WHERE (f.id = $1 OR f.issue_id = $1)
        AND p.id = $2
        AND p.org_id = $3
      LIMIT 1`,
    [data.fixId, data.projectId, data.orgId],
  );
  if (!ownership.rows.length) {
    throw new Error('PR job ownership mismatch for fix/project/org');
  }

  const evidenceBlock = data.evidenceContext
    ? `\n\n### Worker Handoff Evidence Context\n- handoff_trace: ${data.evidenceContext.handoffTraceId || 'unknown'}\n- audit_id: ${data.evidenceContext.auditId || 'unknown'}\n- source_url: ${data.evidenceContext.sourceUrl || 'unknown'}\n- visibility_score: ${data.evidenceContext.visibilityScore ?? 'unknown'}\n- evidence_count: ${data.evidenceContext.evidenceCount ?? 'unknown'}\n- evidence_present_count: ${data.evidenceContext.evidencePresentCount ?? 'unknown'}\n- contradiction_count: ${data.evidenceContext.contradictionCount ?? 'unknown'}\n- reliability_drift: ${data.evidenceContext.reliabilityDrift ?? 'unknown'}\n- normalized_from_legacy: ${data.evidenceContext.normalizedFromLegacy ?? false}\n- BRAG findings/rejected: ${data.evidenceContext.bragFindingsCount ?? 'unknown'} / ${data.evidenceContext.bragRejectedCount ?? 'unknown'}\n- BRAG coverage_ratio: ${data.evidenceContext.bragCoverageRatio ?? 'unknown'}\n- cite_ledger_entries: ${data.evidenceContext.citeLedgerCount ?? 'unknown'}\n- root_hash: ${data.evidenceContext.rootHash || 'unknown'}\n- gate_version: ${data.evidenceContext.gateVersion || 'unknown'}\n- recommendation_count: ${data.evidenceContext.recommendationCount ?? 'unknown'}\n${data.evidenceContext.topFindingIds?.length ? `- top_finding_ids: ${data.evidenceContext.topFindingIds.slice(0, 5).join(', ')}\n` : ''}${data.evidenceContext.topFindingTitles?.length ? `- top_finding_titles: ${data.evidenceContext.topFindingTitles.slice(0, 3).join(' | ')}\n` : ''}${data.evidenceContext.topRecommendationTitles?.length ? `- top_recommendations: ${data.evidenceContext.topRecommendationTitles.slice(0, 3).join(' | ')}\n` : ''}`
    : '';

  if (!isGitHubAppConfigured()) {
    await pool.query(
      `UPDATE v1_fixes f
          SET status = 'failed', updated_at = NOW()
        WHERE status = 'pr_queued'
          AND (f.id = $1 OR f.issue_id = $1)
          AND EXISTS (
            SELECT 1
              FROM v1_issues i
              JOIN v1_audits va ON va.id = i.audit_id
              JOIN v1_projects p ON p.id = va.project_id
             WHERE i.id = f.issue_id
               AND p.id = $2
               AND p.org_id = $3
          )`,
      [data.fixId, data.projectId, data.orgId]
    );
    throw new Error('GitHub App not configured');
  }

  // Create PR via GitHub App
  const result = await createPRViaApp({
    installationId: data.installationId,
    owner: data.repoOwner,
    repo: data.repoName,
    baseBranch: data.baseBranch,
    title: data.title,
    body: `${data.body}${evidenceBlock}`,
    files: data.files.map((f) => ({ ...f, operation: 'update' as const })),
  });

  // Store PR record
  await pool.query(
    `INSERT INTO v1_pull_requests (project_id, fix_id, pr_url, pr_number, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, 'open', NOW(), NOW())`,
    [data.projectId, data.fixId, result.pr_url, result.pr_number]
  );

  // Update fix status
  await pool.query(
    `UPDATE v1_fixes f
        SET status = 'pr_open', updated_at = NOW()
      WHERE status = 'pr_queued'
        AND (f.id = $1 OR f.issue_id = $1)
        AND EXISTS (
          SELECT 1
            FROM v1_issues i
            JOIN v1_audits va ON va.id = i.audit_id
            JOIN v1_projects p ON p.id = va.project_id
           WHERE i.id = f.issue_id
             AND p.id = $2
             AND p.org_id = $3
        )`,
    [data.fixId, data.projectId, data.orgId]
  );
}

export function startPRWorker(): void {
  const connection = getBullMQConnection();
  if (!connection) {
    console.log('[PRWorker] Redis not configured - PR worker disabled');
    return;
  }
  if (workerInstance) return;

  workerInstance = new Worker<PRJobData>('pr', async (job) => {
    const traceId = String((job.data as any)?.traceId || crypto.randomUUID());
    const jobId = String(job.id || `${job.data.fixId}`);
    const dedupeKey = computeDeterministicHash({ fixId: job.data.fixId, projectId: job.data.projectId, repo: `${job.data.repoOwner}/${job.data.repoName}` });

    const claim = await claimWorkerExecution({
      workerName: 'pr_worker',
      jobType: 'pr',
      jobId,
      dedupeKey,
      traceId,
      costUnits: 1,
    });

    if (claim.status === 'already_completed' || claim.status === 'in_progress') {
      console.log(`[PRWorker] trace=${traceId} skipped duplicate job ${jobId} (${claim.status})`);
      return;
    }

    console.log(`[PRWorker] trace=${traceId} processing PR job ${jobId} for fix ${job.data.fixId}`);
    try {
      const decision = await supervisorIntercept({
        traceId,
        userId: String(job.data.userId || 'system'),
        action: 'worker:pr',
        source: 'worker',
        payload: {
          rawLlmOutput: JSON.stringify(job.data),
          models: ['pr-worker'],
          crawledData: { pageText: '', metaDescription: '', entities: [], citations: [] },
        },
        metadata: {
          workerId: 'pr_worker',
          tier: 'observer',
        },
      });

      if (!decision.approved) {
        throw new Error('PR job rejected by supervisor policy');
      }

      await processPRJob(job.data);
      await completeWorkerExecution({
        jobType: 'pr',
        jobId,
        dedupeKey,
        resultHash: computeDeterministicHash({ ok: true, fixId: job.data.fixId, projectId: job.data.projectId }),
      });
      console.log(`[PRWorker] trace=${traceId} completed PR job ${jobId}`);
    } catch (err) {
      await failWorkerExecution({ jobType: 'pr', jobId, dedupeKey });
      throw err;
    }
  }, {
    connection,
    concurrency: 2,
    limiter: { max: 5, duration: 60_000 },
  });

  workerInstance.on('failed', (job, err) => {
    console.error(`[PRWorker] Job ${job?.id} failed:`, err.message);
  });

  console.log('[PRWorker] PR worker started');
}
