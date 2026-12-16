/**
 * exportQueueWorker.ts
 *
 * BullMQ consumer for the `audit-export` queue. Replaces the legacy
 * setInterval + SELECT FOR UPDATE polling loop with Redis-backed scheduling,
 * exponential-backoff retries, concurrency control, and a dead-letter
 * lifecycle.
 *
 * Status machine (mirrored in `audit_export_jobs.status` for UI/observability):
 *   queued ──► processing ──► completed
 *                  │
 *                  ▼ (on error, attempt < attempts)
 *               retry (BullMQ backoff)
 *                  │
 *                  ▼ (on error, attempt ≥ attempts)
 *             dead_letter
 *
 * Backoff: 30s × 2^attempt  (attempt 1→30s, 2→60s, 3→120s)
 */

import { randomUUID, createHmac } from "crypto";
import {
  isDatabaseAvailable,
  getPool,
} from "../services/postgresql.js";
import { loadAccessibleAuditWithColumns } from "../services/auditAccess.js";
import httpFetch from '../lib/httpClient.js';
import { safeJsonParse } from "../lib/jsonUtils.js";
import { Worker } from 'bullmq';
import { getBullMQConnection } from '../infra/queues/connection.js';
import {
  EXPORT_QUEUE_NAME,
  enqueueExportJob,
  reenqueueExportJob,
  getExportQueue,
  type AuditExportFormat,
  type ExportJobPayload,
} from '../infra/queues/exportQueue.js';
import {
  markQueueHeartbeat,
  observeQueueDepth,
  observeQueueJobCompleted,
  observeQueueJobDeadLettered,
  observeQueueJobFailed,
  observeQueueJobStart,
} from '../services/queueObservability.js';

// ─── Constants ────────────────────────────────────────────────────────────────

const MAX_CONCURRENT = 3;                // max parallel jobs (matches old MAX_CONCURRENT)
const MAX_RETRY_ATTEMPTS = 3;            // dead-letter after 3 failures (BullMQ attempts = 4)
const WEBHOOK_TIMEOUT_MS = 15_000;       // 15 s per delivery attempt
const WEBHOOK_SECRET = process.env.EXPORT_WEBHOOK_SECRET || "";
const EXPORT_WORKER_ID = 'export_worker';
// Recovery: re-enqueue DB rows left 'queued' by a Redis outage. Fresh rows get
// a short grace period so the producer's own enqueue call wins.
const RECONCILE_STARTUP_GRACE_S = 30;
const RECONCILE_INTERVAL_MS = 60_000;    // periodic reconciler tick
const RECONCILE_BATCH = 100;             // max rows scanned per pass

// ─── State ────────────────────────────────────────────────────────────────────

let workerInstance: Worker<ExportJobPayload> | null = null;
let reconcileTimer: ReturnType<typeof setInterval> | null = null;

// ─── Serializers (self-contained; mirrors server.ts helpers) ─────────────────

function toCsvCell(v: unknown): string {
  const s = String(v ?? "");
  return s.includes('"') || s.includes(",") || s.includes("\n")
    ? `"${s.replace(/"/g, '""')}"`
    : s;
}

function buildExportPayload(row: any) {
  const result =
    typeof row?.result === "string"
      ? safeJsonParse<any>(row.result)
      : row?.result || null;
  return {
    id: String(row?.id || ""),
    url: String(row?.url || ""),
    visibility_score: Number(row?.visibility_score || 0),
    created_at: row?.created_at || null,
    updated_at: row?.updated_at || null,
    scan_id: row?.scan_id || result?.scan_id || result?.scanId || null,
    result,
    exported_at: new Date().toISOString(),
    system_version:
      process.env.RELEASE_SHA ||
      process.env.RAILWAY_GIT_COMMIT_SHA ||
      "unknown",
  };
}

function serializeCsv(payload: ReturnType<typeof buildExportPayload>): string {
  const recs = Array.isArray(payload.result?.recommendations)
    ? payload.result.recommendations
    : [];
  const rows: string[][] = [
    ["metric", "value"],
    ["id", payload.id],
    ["url", payload.url],
    ["visibility_score", String(payload.visibility_score)],
    ["created_at", String(payload.created_at || "")],
    ["exported_at", payload.exported_at],
    ["system_version", payload.system_version],
    ["recommendations_count", String(recs.length)],
    ...recs.map((r: any, i: number) => [
      `recommendation_${i + 1}`,
      String(r?.title || r?.recommendation || r?.description || ""),
    ]),
  ];
  return rows.map((r) => r.map(toCsvCell).join(",")).join("\n") + "\n";
}

function serializeMarkdown(payload: ReturnType<typeof buildExportPayload>): string {
  const recs = Array.isArray(payload.result?.recommendations)
    ? payload.result.recommendations
    : [];
  return [
    `# AiVIS Cite Ledger Audit Export ${payload.id}`,
    "",
    `- URL: ${payload.url}`,
    `- Visibility score: ${payload.visibility_score}/100`,
    `- Created: ${String(payload.created_at || "N/A")}`,
    `- Exported: ${payload.exported_at}`,
    `- System version: ${payload.system_version}`,
    "",
    "## Summary",
    "",
    String(payload.result?.summary || "No summary available."),
    "",
    `## Recommendations (${recs.length})`,
    "",
    ...recs.map(
      (r: any, i: number) =>
        `${i + 1}. ${String(r?.title || r?.recommendation || r?.description || "Untitled")}`,
    ),
  ].join("\n");
}

function serializeText(payload: ReturnType<typeof buildExportPayload>): string {
  const recs = Array.isArray(payload.result?.recommendations)
    ? payload.result.recommendations
    : [];
  return [
    `AiVIS Cite Ledger Audit Export ${payload.id}`,
    "",
    `URL: ${payload.url}`,
    `Visibility score: ${payload.visibility_score}/100`,
    `Created: ${String(payload.created_at || "N/A")}`,
    `Exported: ${payload.exported_at}`,
    `System version: ${payload.system_version}`,
    "",
    "Summary:",
    String(payload.result?.summary || "No summary available."),
    "",
    `Recommendations (${recs.length}):`,
    ...recs.map(
      (r: any, i: number) =>
        `${i + 1}. ${String(r?.title || r?.recommendation || r?.description || "Untitled")}`,
    ),
  ].join("\n");
}

function serializeFormat(
  format: AuditExportFormat,
  payload: ReturnType<typeof buildExportPayload>,
): { body: string | Buffer; contentType: string } {
  switch (format) {
    case "csv":
      return { body: serializeCsv(payload), contentType: "text/csv" };
    case "md":
      return { body: serializeMarkdown(payload), contentType: "text/markdown" };
    case "txt":
      return { body: serializeText(payload), contentType: "text/plain" };
    default:
      // json (and pdf, pdf delivery via webhook sends json summary instead)
      return {
        body: JSON.stringify(payload, null, 2),
        contentType: "application/json",
      };
  }
}

// ─── HMAC signature ───────────────────────────────────────────────────────────

function signWebhookPayload(body: string, deliveryId: string): string {
  if (!WEBHOOK_SECRET) return "";
  return (
    "sha256=" +
    createHmac("sha256", WEBHOOK_SECRET)
      .update(`${deliveryId}.${body}`)
      .digest("hex")
  );
}

// ─── Webhook delivery ─────────────────────────────────────────────────────────

async function deliverWebhook(
  data: ExportJobPayload,
  payload: ReturnType<typeof buildExportPayload>,
  formats: AuditExportFormat[],
): Promise<void> {
  if (!data.webhookUrl) return;

  const deliveryId = randomUUID();
  const body = JSON.stringify({
    delivery_id: deliveryId,
    job_id: data.jobId,
    audit_id: data.auditId,
    formats,
    schema_version: data.schemaVersion,
    delivered_at: new Date().toISOString(),
    payload,
  });

  const sig = signWebhookPayload(body, deliveryId);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-AiVIS Cite Ledger-Delivery": deliveryId,
    "X-AiVIS Cite Ledger-Job-ID": data.jobId,
    "User-Agent": "AiVIS Cite Ledger-ExportWorker/1.0",
  };
  if (sig) headers["X-AiVIS Cite Ledger-Signature-256"] = sig;

  let responseCode = 0;
  try {
    const resp = await httpFetch(data.webhookUrl, {
      method: 'POST',
      headers,
      body,
      timeoutMs: WEBHOOK_TIMEOUT_MS,
      attempts: 2,
    } as any);
    responseCode = resp.status;
    if (!resp.ok) {
      throw new Error(`Webhook responded with HTTP ${resp.status} ${resp.statusText}`);
    }
  } catch (err) {
    await recordWebhookAttempt(data, deliveryId, responseCode, err);
    throw err;
  }
}

/**
 * Persist a webhook delivery attempt for observability. Best-effort: a failure
 * to record must not mask the original delivery error.
 */
async function recordWebhookAttempt(
  data: ExportJobPayload,
  deliveryId: string,
  responseCode: number,
  error: unknown,
): Promise<void> {
  const pool = getPool();
  const status = responseCode > 0 && responseCode < 400 ? 'success' : 'failed';
  try {
    await pool.query(
      `INSERT INTO audit_export_events
        (id, user_id, workspace_id, audit_id, format, delivery_mode, status, file_name, schema_version, metadata)
       VALUES ($1, $2, $3, $4, 'webhook', 'webhook', $5, NULL, $6, $7::jsonb)`,
      [
        randomUUID(),
        data.userId,
        data.workspaceId,
        data.auditId,
        status,
        data.schemaVersion ?? 1,
        JSON.stringify({
          source: 'export_worker_bullmq',
          job_id: data.jobId,
          delivery_id: deliveryId,
          delivery_attempt: 'webhook',
          response_code: responseCode,
          delivered_at: new Date().toISOString(),
          error: error instanceof Error ? error.message.slice(0, 1000) : String(error ?? ''),
        }),
      ],
    );
  } catch (evtErr) {
    console.error(
      `[ExportWorker] Failed to record webhook attempt for job ${data.jobId} (non-fatal):`,
      evtErr,
    );
  }
}

// ─── DB helpers ───────────────────────────────────────────────────────────────

async function markProcessing(jobId: string): Promise<void> {
  const pool = getPool();
  await pool.query(
    `UPDATE audit_export_jobs
        SET status = 'processing', updated_at = NOW()
      WHERE id = $1`,
    [jobId],
  );
}

async function markCompleted(jobId: string): Promise<void> {
  const pool = getPool();
  await pool.query(
    `UPDATE audit_export_jobs
        SET status = 'completed', updated_at = NOW(), last_error = NULL
      WHERE id = $1`,
    [jobId],
  );
}

async function markFailed(
  jobId: string,
  errorMsg: string,
  retryCount: number,
  deadLetter: boolean,
): Promise<void> {
  const pool = getPool();
  if (deadLetter) {
    await pool.query(
      `UPDATE audit_export_jobs
          SET status = 'dead_letter',
              updated_at = NOW(),
              last_error = $1,
              retry_count = $2
        WHERE id = $3`,
      [errorMsg.slice(0, 2000), retryCount, jobId],
    );
    console.warn(
      `[ExportWorker] Job ${jobId} dead-lettered after ${retryCount} attempts: ${errorMsg}`,
    );
    return;
  }
  await pool.query(
    `UPDATE audit_export_jobs
        SET status = 'retry',
            updated_at = NOW(),
            last_error = $1,
            retry_count = $2
      WHERE id = $3`,
    [errorMsg.slice(0, 2000), retryCount, jobId],
  );
}

// ─── Reconciliation ────────────────────────────────────────────────────────────

type StaleJobRow = {
  id: string;
  user_id: string;
  workspace_id: string | null;
  audit_id: string;
  destination: string;
  webhook_url: string | null;
  formats: unknown;
  schema_version: number;
};

function buildPayloadFromRow(row: StaleJobRow): ExportJobPayload {
  let formats: AuditExportFormat[] = ["json"];
  if (Array.isArray(row.formats)) {
    formats = row.formats as AuditExportFormat[];
  } else {
    const parsed = safeJsonParse<AuditExportFormat[]>(String(row.formats ?? ""));
    if (parsed.ok) formats = parsed.value;
  }
  return {
    jobId: row.id,
    userId: row.user_id,
    workspaceId: row.workspace_id,
    auditId: row.audit_id,
    destination: (row.destination as 'download' | 'webhook') || 'download',
    webhookUrl: row.webhook_url,
    formats,
    schemaVersion: row.schema_version ?? 1,
  };
}

/**
 * DB-authoritative recovery. Finds rows stuck in `queued` past the grace
 * period (e.g. a Redis outage that prevented the producer's enqueue call) and
 * enqueues them into BullMQ. Idempotent: enqueueExportJob uses the DB row id
 * as the BullMQ job id, so an existing job is not duplicated.
 */
export async function reconcileQueuedExports(graceSeconds = RECONCILE_STARTUP_GRACE_S): Promise<number> {
  const pool = getPool();
  let enqueued = 0;

  const { rows } = await pool.query<StaleJobRow>(
    `SELECT id, user_id, workspace_id, audit_id, destination, webhook_url, formats, schema_version
       FROM audit_export_jobs
      WHERE status = 'queued'
        AND created_at < NOW() - ($1::int * INTERVAL '1 second')
      ORDER BY created_at ASC
      LIMIT $2`,
    [graceSeconds, RECONCILE_BATCH],
  ).catch((err: { code?: string }) => {
    // audit_export_jobs is created lazily by the first export request
    // (ensureAuditExportOpsTables in server.ts). Until then there is nothing
    // to reconcile, so a missing table is not an error to log every pass.
    if (err?.code === '42P01') return { rows: [] as StaleJobRow[] };
    throw err;
  });

  for (const row of rows) {
    const ok = await enqueueExportJob(buildPayloadFromRow(row));
    if (ok) enqueued += 1;
    else break; // Redis down again — stop scanning, keep the rest for the next pass
  }

  if (enqueued > 0) {
    console.log(`[ExportWorker] Reconcile: enqueued ${enqueued} stale queued export job(s)`);
  }
  return enqueued;
}

async function reconcileOnce(): Promise<void> {
  try {
    await reconcileQueuedExports(RECONCILE_STARTUP_GRACE_S);
  } catch (err) {
    console.error('[ExportWorker] Reconcile pass failed (non-fatal):', err);
  }
}

// ─── Job execution ────────────────────────────────────────────────────────────

async function processExportJob(data: ExportJobPayload): Promise<void> {
  const pool = getPool();

  // 1. Atomic idempotency guard. Lock the DB row; if another delivery already
  //    completed this job (e.g. BullMQ redelivered after a crash before the
  //    completed update), skip without re-sending webhooks or re-writing events.
  const guard = await pool.query<{ status: string }>(
    `SELECT status
       FROM audit_export_jobs
      WHERE id = $1
      FOR UPDATE`,
    [data.jobId],
  );
  const currentStatus = guard.rows[0]?.status;
  if (!currentStatus) {
    // Row deleted or never existed — nothing to do.
    return;
  }
  if (currentStatus === 'completed') {
    return; // already delivered, idempotent skip
  }

  // 2. Mark DB row as processing (keeps UI in sync)
  await markProcessing(data.jobId);

  // 3. Load audit row through the canonical audit-access helper so workspace
  //    members resolve the same way as other audit-scoped surfaces.
  const auditRow = await loadAccessibleAuditWithColumns(
    data.auditId,
    data.userId,
    'a.id, a.url, a.visibility_score, a.result, a.created_at, a.updated_at',
    pool,
  );
  if (!auditRow) {
    throw new Error(`Audit ${data.auditId} not found for user ${data.userId}`);
  }

  const payload = buildExportPayload(auditRow);
  const formats: AuditExportFormat[] =
    Array.isArray(data.formats) && data.formats.length ? data.formats : ["json"];

  // 4. Deliver if webhook
  if (data.destination === "webhook" && data.webhookUrl) {
    await deliverWebhook(data, payload, formats);
  }
  // For non-webhook jobs (download cadence) the job record is enough,
  // the download endpoint already exists. Execution here marks it done.

  // 5. Write export event for each format
  const nowIso = new Date().toISOString();
  for (const format of formats) {
    const { body } = serializeFormat(format, payload);
    const fileName = `aivis-audit-${data.auditId}-${nowIso.slice(0, 10)}.${format}`;
    try {
      await pool.query(
        `INSERT INTO audit_export_events
          (id, user_id, workspace_id, audit_id, format, delivery_mode, status, file_name, schema_version, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)`,
        [
          randomUUID(),
          data.userId,
          data.workspaceId,
          data.auditId,
          format,
          data.destination,
          "success",
          fileName,
          data.schemaVersion ?? 1,
          JSON.stringify({
            source: "export_worker_bullmq",
            job_id: data.jobId,
            bytes: Buffer.byteLength(body),
          }),
        ],
      );
    } catch (evtErr) {
      // Non-fatal, log and continue
      console.error(
        `[ExportWorker] Failed to write export event for job ${data.jobId} format ${format}:`,
        evtErr,
      );
    }
  }

  // 6. Mark DB job completed
  await markCompleted(data.jobId);
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Start the BullMQ worker. Safe to call multiple times, only one worker runs.
 * Also runs the startup reconciliation (DB-authoritative recovery for rows
 * stuck in `queued` after a Redis outage) and the periodic reconciler.
 */
export function startExportQueueWorker(databaseReady = isDatabaseAvailable()): void {
  const connection = getBullMQConnection();
  if (!connection) {
    console.log('[ExportWorker] Redis not configured, worker disabled');
    return;
  }
  if (!databaseReady) {
    console.warn('[ExportWorker] Database unavailable, worker disabled');
    return;
  }
  if (workerInstance) return;

  workerInstance = new Worker<ExportJobPayload>(
    EXPORT_QUEUE_NAME,
    async (job) => {
      await processExportJob(job.data);
    },
    {
      connection,
      concurrency: MAX_CONCURRENT,
    },
  );

  // Single source of truth for queue metrics. Each BullMQ lifecycle event
  // produces exactly one observability mutation; do NOT also observe inside
  // the processor (would double-count `completed` and `failed`).
  workerInstance.on('active', (job) => {
    markQueueHeartbeat(EXPORT_QUEUE_NAME, EXPORT_WORKER_ID);
    observeQueueJobStart(EXPORT_QUEUE_NAME, EXPORT_WORKER_ID, job);
  });

  workerInstance.on('completed', (job) => {
    observeQueueJobCompleted(EXPORT_QUEUE_NAME, EXPORT_WORKER_ID, job);
    console.log(`[ExportWorker] BullMQ job ${job.id} completed`);
  });

  workerInstance.on('failed', async (job, err) => {
    if (!job) return;
    const attempt = job.attemptsMade;
    const max = job.opts.attempts ?? MAX_RETRY_ATTEMPTS + 1;
    const msg = (err as Error)?.message?.slice(0, 2000) ?? String(err ?? 'unknown');
    const deadLetter = attempt >= max;
    try {
      await markFailed(job.data.jobId, msg, deadLetter ? attempt - 1 : attempt, deadLetter);
      if (deadLetter) {
        observeQueueJobDeadLettered(EXPORT_QUEUE_NAME, EXPORT_WORKER_ID, job);
      }
    } catch (dbErr) {
      console.error('[ExportWorker] Failed to write failure record:', dbErr);
    }
    observeQueueJobFailed(EXPORT_QUEUE_NAME, EXPORT_WORKER_ID, err, job);
    if (deadLetter) {
      console.warn(
        `[ExportWorker] ${job.data.jobId} dead-lettered after ${attempt} attempts`,
      );
    }
  });

  workerInstance.on('error', (err) => {
    console.error('[ExportWorker] worker error:', err);
  });

  // Startup reconciliation: enqueue DB rows stuck in `queued` past the grace
  // period (Redis outage during producer INSERT). DB remains authoritative.
  void reconcileOnce();

  // Periodic reconciler: re-runs every minute so worker restarts and missed
  // enqueues self-heal even if the startup pass raced a producer enqueue.
  if (!reconcileTimer) {
    reconcileTimer = setInterval(() => {
      void reconcileOnce();
    }, RECONCILE_INTERVAL_MS);
    if (reconcileTimer && typeof (reconcileTimer as any).unref === 'function') {
      (reconcileTimer as any).unref();
    }
  }

  console.log(`[ExportWorker] BullMQ worker started (queue: ${EXPORT_QUEUE_NAME}, concurrency=${MAX_CONCURRENT})`);
}

/**
 * Stop the BullMQ worker and the periodic reconciler. Called during graceful
 * shutdown. Null-safe: tolerates the worker never having started, Redis having
 * disappeared after startup, and partial startup failures.
 */
export function stopExportQueueWorker(): Promise<void> {
  if (reconcileTimer) {
    clearInterval(reconcileTimer);
    reconcileTimer = null;
  }
  const worker = workerInstance;
  workerInstance = null;
  return worker?.close() ?? Promise.resolve();
}

/**
 * Re-queue a dead_letter job for immediate retry.
 * Returns true if a job was re-queued, false if not found or wrong status.
 */
export async function requeueDeadLetterJob(
  jobId: string,
  userId: string,
  workspaceId: string | null = null,
): Promise<boolean> {
  const pool = getPool();
  const jobLookup = await pool.query<StaleJobRow>(
    `SELECT id, user_id, workspace_id, audit_id, destination, webhook_url, formats, schema_version
       FROM audit_export_jobs
      WHERE id = $1
        AND status = 'dead_letter'`,
    [jobId],
  );
  const jobRow = jobLookup.rows[0];
  if (!jobRow) {
    return false;
  }

  const hasAuditAccess = await loadAccessibleAuditWithColumns(
    jobRow.audit_id,
    userId,
    'a.id',
    pool,
  );
  if (!hasAuditAccess) {
    return false;
  }

  const { rowCount } = await pool.query(
    `UPDATE audit_export_jobs
        SET status = 'queued',
            retry_count = 0,
            next_retry_at = NULL,
            last_error = NULL,
            updated_at = $1
      WHERE id = $2
        AND user_id = $3
        AND workspace_id IS NOT DISTINCT FROM $4
        AND status = 'dead_letter'`,
    [new Date().toISOString(), jobId, userId, workspaceId ?? jobRow.workspace_id],
  );
  if ((rowCount ?? 0) === 0) {
    return false;
  }

  // Re-enqueue into BullMQ for immediate processing (fresh BullMQ job id).
  const enqueued = await reenqueueExportJob(buildPayloadFromRow(jobRow));

  if (!enqueued) {
    // Redis unavailable — leave the DB row queued so a later enqueue can pick
    // it up; still report success to the caller.
    console.warn(
      `[ExportWorker] Requeued DB row ${jobId} but Redis unavailable; will be picked up when queue is available`,
    );
  }

  return true;
}

