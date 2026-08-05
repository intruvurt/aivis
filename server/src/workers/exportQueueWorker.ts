/**
 * exportQueueWorker.ts
 *
 * Background worker that polls `audit_export_jobs`, executes pending/retry
 * jobs, delivers payloads to webhook URLs, and manages retry/backoff/DLQ
 * status transitions.
 *
 * Status machine:
 *   queued ──► processing ──► completed
 *                  │
 *                  ▼ (on error, attempt < MAX_RETRY)
 *               failed ──► retry (after backoff delay)
 *                  │
 *                  ▼ (on error, attempt ≥ MAX_RETRY)
 *             dead_letter
 *
 * Backoff: 30s × 2^attempt  (attempt 1→30s, 2→60s, 3→120s)
 */

import { randomUUID, createHmac } from "crypto";
import { getPool, isDatabaseAvailable } from "../services/postgresql.js";
import { loadAccessibleAuditWithColumns } from "../services/auditAccess.js";
import httpFetch from '../lib/httpClient.js';
import { safeJsonParse } from "../lib/jsonUtils.js";

// ─── Constants ────────────────────────────────────────────────────────────────

const POLL_INTERVAL_MS = 15_000;         // poll every 15 s
const MAX_CONCURRENT = 3;                // max parallel jobs
const MAX_RETRY_ATTEMPTS = 3;            // dead-letter after 3 failures
const BACKOFF_BASE_SECONDS = 30;         // 30s × 2^attempt
const WEBHOOK_TIMEOUT_MS = 15_000;       // 15 s per delivery attempt
const WEBHOOK_SECRET = process.env.EXPORT_WEBHOOK_SECRET || "";

// ─── Types ────────────────────────────────────────────────────────────────────

type AuditExportFormat = "json" | "csv" | "md" | "txt" | "pdf";

interface ExportJob {
  id: string;
  user_id: string;
  workspace_id: string | null;
  audit_id: string;
  status: string;
  cadence: string;
  destination: string;
  webhook_url: string | null;
  formats: AuditExportFormat[];
  schema_version: number;
  retry_count: number;
  next_retry_at: string | null;
  created_at: string;
  updated_at: string;
  last_error: string | null;
}

// ─── State ────────────────────────────────────────────────────────────────────

let _timer: ReturnType<typeof setInterval> | null = null;
let _active = 0;
let _running = false;
let _tableReady = false;

// ─── Table bootstrap ──────────────────────────────────────────────────────────

/**
 * Ensures audit_export_jobs and its indexes exist before any query is run.
 * Idempotent, skips after first successful run. Mirrors the DDL in server.ts
 * so the worker is self-sufficient on a fresh deployment where the lazy
 * ensureAuditExportOpsTables() route-handler path has not yet been triggered.
 */
async function ensureTableReady(): Promise<void> {
  if (_tableReady) return;
  const pool = getPool();

  // ── jobs table (queue) ──────────────────────────────────────────────────
  await pool.query(`
    CREATE TABLE IF NOT EXISTS audit_export_jobs (
      id              TEXT PRIMARY KEY,
      user_id         TEXT NOT NULL,
      workspace_id    TEXT,
      audit_id        TEXT NOT NULL,
      status          TEXT NOT NULL DEFAULT 'queued',
      cadence         TEXT NOT NULL DEFAULT 'manual',
      destination     TEXT NOT NULL DEFAULT 'download',
      webhook_url     TEXT,
      formats         JSONB NOT NULL,
      schema_version  INTEGER NOT NULL DEFAULT 1,
      retry_count     INTEGER NOT NULL DEFAULT 0,
      next_retry_at   TIMESTAMPTZ,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_error      TEXT
    )
  `);

  // Defensive column add for older deployments that already had the table
  await pool.query(
    `ALTER TABLE audit_export_jobs ADD COLUMN IF NOT EXISTS workspace_id TEXT`,
  );

  // ── events table (audit log of delivered exports) ───────────────────────
  await pool.query(`
    CREATE TABLE IF NOT EXISTS audit_export_events (
      id              TEXT PRIMARY KEY,
      user_id         TEXT NOT NULL,
      workspace_id    TEXT,
      audit_id        TEXT NOT NULL,
      format          TEXT NOT NULL,
      delivery_mode   TEXT NOT NULL,
      status          TEXT NOT NULL DEFAULT 'success',
      file_name       TEXT,
      schema_version  INTEGER NOT NULL DEFAULT 1,
      metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  // Defensive column add (matches the line that was previously failing)
  await pool.query(
    `ALTER TABLE audit_export_events ADD COLUMN IF NOT EXISTS workspace_id TEXT`,
  );

  // ── indexes ─────────────────────────────────────────────────────────────
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_audit_export_jobs_user_created
      ON audit_export_jobs (user_id, created_at DESC)
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_audit_export_jobs_workspace_created
      ON audit_export_jobs (workspace_id, created_at DESC)
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_audit_export_jobs_user_status
      ON audit_export_jobs (user_id, status)
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_audit_export_jobs_retry
      ON audit_export_jobs (status, next_retry_at)
      WHERE status IN ('queued', 'retry')
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_audit_export_events_user_created
      ON audit_export_events (user_id, created_at DESC)
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_audit_export_events_workspace_created
      ON audit_export_events (workspace_id, created_at DESC)
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_audit_export_events_audit
      ON audit_export_events (audit_id)
  `);

  _tableReady = true;
}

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
    scan_id: row?.scan_id || null,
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
  job: ExportJob,
  payload: ReturnType<typeof buildExportPayload>,
  formats: AuditExportFormat[],
): Promise<void> {
  if (!job.webhook_url) return;

  const deliveryId = randomUUID();
  const body = JSON.stringify({
    delivery_id: deliveryId,
    job_id: job.id,
    audit_id: job.audit_id,
    formats,
    schema_version: job.schema_version,
    delivered_at: new Date().toISOString(),
    payload,
  });

  const sig = signWebhookPayload(body, deliveryId);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-AiVIS Cite Ledger-Delivery": deliveryId,
    "X-AiVIS Cite Ledger-Job-ID": job.id,
    "User-Agent": "AiVIS Cite Ledger-ExportWorker/1.0",
  };
  if (sig) headers["X-AiVIS Cite Ledger-Signature-256"] = sig;

  try {
    const resp = await httpFetch(job.webhook_url, {
      method: 'POST',
      headers,
      body,
      timeoutMs: WEBHOOK_TIMEOUT_MS,
      attempts: 2,
    } as any);
    if (!resp.ok) {
      throw new Error(`Webhook responded with HTTP ${resp.status} ${resp.statusText}`);
    }
  } finally {
    // no-op
  }
}

// ─── DB helpers ───────────────────────────────────────────────────────────────

async function claimNextJob(): Promise<ExportJob | null> {
  const pool = getPool();
  const now = new Date().toISOString();

  // SELECT FOR UPDATE SKIP LOCKED, atomic claim; avoids double-processing
  const { rows } = await pool.query<ExportJob>(
    `UPDATE audit_export_jobs
        SET status = 'processing',
            updated_at = $1
      WHERE id = (
        SELECT id FROM audit_export_jobs
         WHERE status IN ('queued', 'retry')
           AND (next_retry_at IS NULL OR next_retry_at <= $1)
         ORDER BY created_at ASC
         LIMIT 1
         FOR UPDATE SKIP LOCKED
      )
      RETURNING *`,
    [now],
  );
  return rows[0] ?? null;
}

async function markCompleted(jobId: string): Promise<void> {
  const pool = getPool();
  await pool.query(
    `UPDATE audit_export_jobs
        SET status = 'completed', updated_at = $1, last_error = NULL
      WHERE id = $2`,
    [new Date().toISOString(), jobId],
  );
}

async function markFailed(
  jobId: string,
  errorMsg: string,
  retryCount: number,
): Promise<void> {
  const pool = getPool();
  const now = new Date();

  if (retryCount >= MAX_RETRY_ATTEMPTS) {
    // dead-letter
    await pool.query(
      `UPDATE audit_export_jobs
          SET status = 'dead_letter',
              updated_at = $1,
              last_error = $2,
              retry_count = $3
        WHERE id = $4`,
      [now.toISOString(), errorMsg.slice(0, 2000), retryCount, jobId],
    );
    console.warn(
      `[ExportWorker] Job ${jobId} dead-lettered after ${retryCount} attempts: ${errorMsg}`,
    );
    return;
  }

  // exponential backoff: 30s × 2^retryCount
  const delaySec = BACKOFF_BASE_SECONDS * Math.pow(2, retryCount);
  const nextRetry = new Date(now.getTime() + delaySec * 1000);

  await pool.query(
    `UPDATE audit_export_jobs
        SET status = 'retry',
            updated_at = $1,
            last_error = $2,
            retry_count = $3,
            next_retry_at = $4
      WHERE id = $5`,
    [
      now.toISOString(),
      errorMsg.slice(0, 2000),
      retryCount,
      nextRetry.toISOString(),
      jobId,
    ],
  );
  console.warn(
    `[ExportWorker] Job ${jobId} will retry (attempt ${retryCount + 1}/${MAX_RETRY_ATTEMPTS}) at ${nextRetry.toISOString()}: ${errorMsg}`,
  );
}

// ─── Job execution ────────────────────────────────────────────────────────────

async function executeJob(job: ExportJob): Promise<void> {
  const pool = getPool();

  // Load audit row through the canonical audit-access helper so workspace members
  // resolve the same way as other audit-scoped surfaces.
  const auditRow = await loadAccessibleAuditWithColumns(
    job.audit_id,
    job.user_id,
    'a.id, a.url, a.visibility_score, a.result, a.scan_id, a.created_at, a.updated_at',
    pool,
  );
  if (!auditRow) {
    throw new Error(`Audit ${job.audit_id} not found for user ${job.user_id}`);
  }

  const payload = buildExportPayload(auditRow);
  const _parsedFormats = Array.isArray(job.formats)
    ? null
    : safeJsonParse<AuditExportFormat[]>(String(job.formats));
  const formats: AuditExportFormat[] = Array.isArray(job.formats)
    ? job.formats
    : (_parsedFormats && _parsedFormats.ok ? _parsedFormats.value : ["json"]);

  if (job.destination === "webhook" && job.webhook_url) {
    await deliverWebhook(job, payload, formats);
  }
  // For non-webhook jobs (download cadence) the job record is enough,
  // the download endpoint already exists. Execution here marks it done.

  // Write export event for each format
  const nowIso = new Date().toISOString();
  for (const format of formats) {
    const { body } = serializeFormat(format, payload);
    const fileName = `aivis-audit-${job.audit_id}-${nowIso.slice(0, 10)}.${format}`;
    try {
      await pool.query(
        `INSERT INTO audit_export_events
          (id, user_id, workspace_id, audit_id, format, delivery_mode, status, file_name, schema_version, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)`,
        [
          randomUUID(),
          job.user_id,
          job.workspace_id,
          job.audit_id,
          format,
          job.destination,
          "success",
          fileName,
          job.schema_version ?? 1,
          JSON.stringify({
            source: "export_worker",
            job_id: job.id,
            bytes: Buffer.byteLength(body),
          }),
        ],
      );
    } catch (evtErr) {
      // Non-fatal, log and continue
      console.error(
        `[ExportWorker] Failed to write export event for job ${job.id} format ${format}:`,
        evtErr,
      );
    }
  }
}

// ─── Poll loop ────────────────────────────────────────────────────────────────

async function runOnce(): Promise<void> {
  if (_active >= MAX_CONCURRENT) return;

  // Skip silently while the database is known-unavailable; avoids flooding logs
  // with timeout errors every 15 s.  isDatabaseAvailable() flips back to true
  // once the pool emits a successful 'connect' event.
  if (!isDatabaseAvailable()) return;

  try {
    await ensureTableReady();
  } catch (err) {
    console.error("[ExportWorker] Failed to ensure table:", err);
    return;
  }

  let job: ExportJob | null = null;
  try {
    job = await claimNextJob();
  } catch (err) {
    console.error("[ExportWorker] Failed to claim job:", err);
    return;
  }

  if (!job) return;

  _active++;
  const retryCount = Number(job.retry_count ?? 0);

  try {
    await executeJob(job);
    await markCompleted(job.id);
    console.log(`[ExportWorker] Job ${job.id} completed successfully`);
  } catch (err: any) {
    const msg = err instanceof Error ? err.message : String(err ?? "unknown");
    console.error(`[ExportWorker] Job ${job.id} failed (attempt ${retryCount + 1}):`, msg);
    await markFailed(job.id, msg, retryCount + 1).catch((dbErr) => {
      console.error("[ExportWorker] Failed to write failure record:", dbErr);
    });
  } finally {
    _active--;
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Start the polling loop. Safe to call multiple times, only one loop runs.
 */
export function startExportQueueWorker(): void {
  if (_running) return;
  _running = true;

  _timer = setInterval(() => {
    // Fire multiple concurrent slots if needed
    for (let i = _active; i < MAX_CONCURRENT; i++) {
      runOnce().catch((err) => {
        console.error("[ExportWorker] runOnce error:", err);
      });
    }
  }, POLL_INTERVAL_MS);

  // Unref so the timer doesn't keep the process alive if everything else exits
  if (_timer && typeof (_timer as any).unref === "function") {
    (_timer as any).unref();
  }

  console.log(
    `[ExportWorker] Started, polling every ${POLL_INTERVAL_MS / 1000}s, max ${MAX_CONCURRENT} concurrent`,
  );
}

/**
 * Stop the polling loop. Called during graceful shutdown.
 */
export function stopExportQueueWorker(): void {
  if (_timer) {
    clearInterval(_timer);
    _timer = null;
  }
  _running = false;
  console.log("[ExportWorker] Stopped");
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
  const jobLookup = await pool.query<{ audit_id: string; workspace_id: string | null }>(
    `SELECT audit_id, workspace_id
       FROM audit_export_jobs
      WHERE id = $1
        AND status = 'dead_letter'`
    ,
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
  return (rowCount ?? 0) > 0;
}

