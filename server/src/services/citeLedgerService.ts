/**
 * Cite Ledger Service, Express-equivalent of the Cloudflare Worker queue pipeline.
 *
 * Architecture mapping:
 *   CF Worker fetch()   → runCiteLedgerPipeline() (audit status logging + pipeline execution)
 *   CF Worker queue()   → processCiteLedgerPipeline() (entity anchor + drift + warnings)
 *   CF BROWSER binding  → existing scraper  (Puppeteer)
 *
 * Key invariants (from Worker spec):
 *   1. No score without evidence (hard guard)
 *   2. Entity anchor on every write (no entity drift)
 *   3. Pipeline status tracked on audit.result JSON
 *   4. Deterministic evidence IDs at extraction time
 */

import { createHash, randomBytes, randomUUID } from 'crypto';
import { getPool } from './postgresql.js';
import { resolveEntity, recordDriftScore, upsertEntityVariant } from './entityService.js';
import {
  runWithTraceContext,
  enrichTraceContext,
  getTraceContext,
  type TraceContext,
} from './traceContext.js';
import {
  enqueueCiteLedgerPipelineJob,
  type CiteLedgerPipelineJobData,
} from '../infra/queues/citeLedgerQueue.js';
import type {
  AuditEvidenceEntry,
  EvidenceLedgerClaimType,
  EvidenceLedgerEntry,
  EvidenceLedgerProjection,
  EvidenceRef,
  PublicLedgerEntry,
  PublicLedgerRedactionLevel,
  PublicLedgerView,
} from '@aivis/shared-types';
import type { PoolClient } from 'pg';
import { computeEvidenceHash, computeLedgerHash, type CiteLedgerInsert, type CiteLedgerSourceType } from '../lib/citeLedgerPipeline.js';

const CITE_LEDGER_SCHEMA_CACHE_TTL_MS = 5 * 60 * 1000;

let cachedCiteLedgerColumns:
  | {
    expiresAtMs: number;
    columns: Set<string>;
  }
  | null = null;

let cachedCanonicalCitationLedgerColumns:
  | {
    expiresAtMs: number;
    columns: Set<string>;
  }
  | null = null;

async function getCiteLedgerColumns(): Promise<Set<string>> {
  const now = Date.now();
  if (cachedCiteLedgerColumns && cachedCiteLedgerColumns.expiresAtMs > now) {
    return cachedCiteLedgerColumns.columns;
  }

  const pool = getPool();
  const { rows } = await pool.query<{ column_name: string }>(
    `SELECT column_name
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'cite_ledger'`,
  );

  const columns = new Set<string>(rows.map((r) => String(r.column_name || '').trim()));
  cachedCiteLedgerColumns = {
    expiresAtMs: now + CITE_LEDGER_SCHEMA_CACHE_TTL_MS,
    columns,
  };
  return columns;
}


async function getCanonicalCitationLedgerColumns(): Promise<Set<string>> {
  const now = Date.now();
  if (cachedCanonicalCitationLedgerColumns && cachedCanonicalCitationLedgerColumns.expiresAtMs > now) {
    return cachedCanonicalCitationLedgerColumns.columns;
  }

  const pool = getPool();
  const { rows } = await pool.query<{ column_name: string }>(
    `SELECT column_name
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'citation_ledger'`,
  );

  const columns = new Set<string>(rows.map((r) => String(r.column_name || '').trim()));
  cachedCanonicalCitationLedgerColumns = {
    expiresAtMs: now + CITE_LEDGER_SCHEMA_CACHE_TTL_MS,
    columns,
  };
  return columns;
}

async function updateAuditPipelineStatus(
  auditRunId: string,
  status: 'queued' | 'processing' | 'completed' | 'failed' | 'skipped_non_forensic',
  details?: Record<string, unknown>,
): Promise<void> {
  const pool = getPool();
  await pool.query(
    `UPDATE audits
     SET result = jsonb_set(
       COALESCE(result, '{}'::jsonb),
       '{cite_ledger_pipeline}',
       COALESCE(result->'cite_ledger_pipeline', '{}'::jsonb)
         || jsonb_build_object(
           'status', $2::text,
           'updated_at', NOW(),
           'details', COALESCE($3::jsonb, '{}'::jsonb)
         ),
       true
     ),
     updated_at = NOW()
     WHERE id = $1`,
    [auditRunId, status, JSON.stringify(details || {})],
  );
}

async function appendDriftWarningToAudit(
  auditRunId: string,
  warning: {
    entityId: string;
    currentScore: number;
    priorAverage: number;
    driftDelta: number;
  },
): Promise<void> {
  const pool = getPool();
  await pool.query(
    `UPDATE audits
     SET result = jsonb_set(
       jsonb_set(
         COALESCE(result, '{}'::jsonb),
         '{drift_warning}',
         $2::jsonb,
         true
       ),
       '{warnings}',
       COALESCE(result->'warnings', '[]'::jsonb) || to_jsonb(
         ARRAY[
           format(
             'Visibility drift detected for %s: score delta %.1f vs last-3 average %.1f',
             $3,
             $4,
             $5
           )
         ]
       ),
       true
     ),
     updated_at = NOW()
     WHERE id = $1`,
    [
      auditRunId,
      JSON.stringify({
        severity: 'warning',
        type: 'visibility_drift_drop',
        entity_id: warning.entityId,
        current_score: warning.currentScore,
        prior_average: warning.priorAverage,
        drift_delta: warning.driftDelta,
        threshold_points: 10,
        triggered_at: new Date().toISOString(),
      }),
      warning.entityId,
      warning.driftDelta,
      warning.priorAverage,
    ],
  );
}

// ─── Cite Ledger queries ──────────────────────────────────────────────────────

/**
 * Get cite ledger entries for a specific audit run.
 * Each entry has a cryptographic chain hash linking it to the previous.
 */
export async function getCiteLedgerForRun(
  auditRunId: string,
  options?: {
    limit?: number;
    offset?: number;
  },
) {
  const pool = getPool();
  try {
    const limit = Math.max(1, Math.min(Number(options?.limit) || 100, 200));
    const offset = Math.max(Number(options?.offset) || 0, 0);

    const canonicalColumns = await getCanonicalCitationLedgerColumns();
    if (canonicalColumns.size > 0) {
      const { rows } = await pool.query(
        `SELECT cl.id,
                row_number() OVER (ORDER BY cl.created_at ASC, cl.id ASC)::int AS sequence,
                ('citation_ledger:' || cl.id::text) AS brag_id,
                cl.evidence_hash AS content_hash,
                NULL::text AS previous_hash,
                cl.ledger_hash AS chain_hash,
                NULL::text AS entity_id,
                cl.id::text AS evidence_id,
                cl.raw_evidence,
                cl.extracted_signal,
                cl.source_type,
                cl.model,
                cl.cited,
                cl.mentioned,
                cl.created_at
           FROM citation_ledger cl
           JOIN scan_runs sr ON sr.id = cl.scan_id
          WHERE sr.audit_id = $1 OR sr.id = $1
          ORDER BY cl.created_at ASC, cl.id ASC
          LIMIT $2 OFFSET $3`,
        [auditRunId, limit, offset],
      );
      if (rows.length > 0) return rows;
    }

    const available = await getCiteLedgerColumns();
    if (available.size === 0) {
      return [];
    }

    const orderedColumns = [
      'id',
      'sequence',
      'brag_id',
      'content_hash',
      'previous_hash',
      'chain_hash',
      'entity_id',
      'evidence_id',
      'created_at',
    ];

    const selected = orderedColumns.filter((column) => available.has(column));
    const safeColumns = selected.length > 0 ? selected : ['id'];

    const { rows } = await pool.query(
      `SELECT ${safeColumns.join(', ')}
         FROM cite_ledger
        WHERE audit_run_id = $1
        ORDER BY sequence ASC
        LIMIT $2 OFFSET $3`,
      [auditRunId, limit, offset],
    );
    return rows;
  } catch (err: any) {
    const code = String(err?.code || '');
    if (code === '42P01' || code === '42703') {
      console.warn(
        `[cite-ledger] getCiteLedgerForRun schema mismatch for audit_run_id=${auditRunId}: ${err?.message || 'unknown error'}`,
      );
      return [];
    }
    throw err;
  }
}

export async function getCiteLedgerRunEntryCount(auditRunId: string): Promise<number> {
  const pool = getPool();
  try {
    const canonicalColumns = await getCanonicalCitationLedgerColumns();
    if (canonicalColumns.size > 0) {
      const { rows } = await pool.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total
           FROM citation_ledger cl
           JOIN scan_runs sr ON sr.id = cl.scan_id
          WHERE sr.audit_id = $1 OR sr.id = $1`,
        [auditRunId],
      );
      const total = Number(rows[0]?.total || 0);
      if (total > 0) return total;
    }

    const { rows } = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
         FROM cite_ledger
        WHERE audit_run_id = $1`,
      [auditRunId],
    );
    return Number(rows[0]?.total || 0);
  } catch (err: any) {
    const code = String(err?.code || '');
    if (code === '42P01') {
      console.warn(
        `[cite-ledger] getCiteLedgerRunEntryCount schema mismatch for audit_run_id=${auditRunId}: ${err?.message || 'unknown error'}`,
      );
      return 0;
    }
    throw err;
  }
}

/**
 * Get cite ledger summary for an entity across all runs.
 */
export async function getEntityCiteLedgerSummary(entityId: string) {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT cl.audit_run_id,
            COUNT(*)::int AS entry_count,
            MIN(cl.created_at) AS first_entry,
            MAX(cl.created_at) AS last_entry
     FROM cite_ledger cl
     INNER JOIN cite_ledger_entity_links link
       ON link.cite_ledger_id = cl.id
     WHERE link.entity_id = $1
     GROUP BY cl.audit_run_id
     ORDER BY MAX(cl.created_at) DESC
     LIMIT 50`,
    [entityId],
  );
  return rows;
}

// ─── Entity-anchored cite ledger write ────────────────────────────────────────

/**
 * Append entity linkage rows for cite ledger entries in a given audit run.
 * Uses append-only joins instead of mutating cite_ledger rows.
 */
export async function anchorCiteLedgerToEntity(
  auditRunId: string,
  entityId: string,
): Promise<void> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO cite_ledger_entity_links (cite_ledger_id, audit_run_id, entity_id)
       SELECT cl.id, cl.audit_run_id, $1
       FROM cite_ledger cl
       WHERE cl.audit_run_id = $2
         AND (cl.entity_id = $1 OR cl.entity_id IS NULL)
       ON CONFLICT (cite_ledger_id, entity_id) DO NOTHING`,
      [entityId, auditRunId],
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Stamp entity_id onto audit_evidence entries for a given audit run.
 */
export async function anchorEvidenceToEntity(
  auditRunId: string,
  entityId: string,
): Promise<void> {
  const pool = getPool();
  await pool.query(
    `UPDATE audit_evidence SET entity_id = $1 WHERE audit_run_id = $2 AND entity_id IS NULL`,
    [entityId, auditRunId],
  );
}

/**
 * Link authors and publishers to citation_ledger entries for a given audit run.
 * Parses entity_refs from extracted_signal JSONB, resolves author/publisher entities,
 * and updates citation_ledger.author_id / .publisher_id.
 * Also creates cite_ledger_entity_links with role='author' or 'publisher'.
 */
export async function linkAuthorsAndPublishersToCiteLedger(
  auditRunId: string,
  userId: string | null,
): Promise<void> {
  const pool = getPool();

  // Get all citation ledger entries for this audit run with extracted_signal
  const { rows: citeLedgerRows } = await pool.query(
    `SELECT id, extracted_signal, source_id FROM citation_ledger
     WHERE audit_run_id = $1 AND extracted_signal IS NOT NULL`,
    [auditRunId],
  );

  for (const row of citeLedgerRows) {
    const citeLedgerId = row.id as string;
    const extractedSignal = row.extracted_signal as Record<string, unknown> || {};
    const entityRefs = (extractedSignal.entity_refs || []) as Array<{ name: string; type: string; role?: string }>;

    // Track author and publisher IDs resolved during this iteration
    let authorId: string | null = null;
    let publisherId: string | null = null;

    for (const ref of entityRefs) {
      const refType = String(ref.type || '').toLowerCase();
      const refRole = String(ref.role || 'subject').toLowerCase();
      const refName = String(ref.name || '').trim();

      if (!refName) continue;

      // Resolve author or publisher based on role or type
      try {
        if (refRole === 'author' || refType === 'person') {
          const { resolveAuthor } = await import('./entityService.js');
          authorId = await resolveAuthor(userId, refName);
        } else if (refRole === 'publisher' || refType === 'organization') {
          const { resolvePublisher } = await import('./entityService.js');
          publisherId = await resolvePublisher(userId, refName);
        }
      } catch (err) {
        console.warn(
          `[cite-ledger] Failed to link author/publisher: cite_ledger_id=${citeLedgerId} ` +
          `ref_name=${refName} ref_type=${refType} error=${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    // Update citation_ledger with resolved author/publisher IDs
    if (authorId || publisherId) {
      await pool.query(
        `UPDATE citation_ledger SET author_id = $1, publisher_id = $2 WHERE id = $3`,
        [authorId, publisherId, citeLedgerId],
      );

      // Also create cite_ledger_entity_links for author and publisher with role
      if (authorId) {
        await pool.query(
          `INSERT INTO cite_ledger_entity_links (cite_ledger_id, audit_run_id, entity_id, role)
           VALUES ($1, $2, $3, 'author')
           ON CONFLICT (cite_ledger_id, entity_id) DO NOTHING`,
          [citeLedgerId, auditRunId, authorId],
        );
      }

      if (publisherId) {
        await pool.query(
          `INSERT INTO cite_ledger_entity_links (cite_ledger_id, audit_run_id, entity_id, role)
           VALUES ($1, $2, $3, 'publisher')
           ON CONFLICT (cite_ledger_id, entity_id) DO NOTHING`,
          [citeLedgerId, auditRunId, publisherId],
        );
      }
    }
  }
}

// ─── Author/Publisher Collision Detection ──────────────────────────────────

/**
 * Detect author/publisher collisions within a cite_ledger snapshot.
 * Identifies when multiple author_ids or publisher_ids may refer to the same person/org
 * based on name normalization and canonical ID matching.
 * Raises collision alerts for human review without blocking the pipeline.
 */
async function detectAuthorPublisherCollisions(
  auditRunId: string,
): Promise<void> {
  const pool = getPool();

  try {
    // Fetch all authors linked to citations in this audit
    const { rows: authorRows } = await pool.query(
      `SELECT DISTINCT cl.author_id, a.name_variants, a.canonical_author_id
         FROM citation_ledger cl
         LEFT JOIN authors a ON cl.author_id = a.id
        WHERE cl.audit_run_id = $1 AND cl.author_id IS NOT NULL`,
      [auditRunId],
    );

    // Group by canonical_author_id to detect multiple author_ids with same canonical
    const canonicalToIds = new Map<string, string[]>();
    for (const row of authorRows) {
      const authorId = row.author_id as string;
      const canonicalId = row.canonical_author_id as string | null;
      if (canonicalId) {
        if (!canonicalToIds.has(canonicalId)) {
          canonicalToIds.set(canonicalId, []);
        }
        const ids = canonicalToIds.get(canonicalId)!;
        if (!ids.includes(authorId)) {
          ids.push(authorId);
        }
      }
    }

    // Alert on collisions: same canonical_author_id with multiple author_ids
    for (const [canonicalId, authorIds] of canonicalToIds) {
      if (authorIds.length > 1) {
        console.warn(
          `[cite-ledger-collision] Multiple author entities map to canonical '${canonicalId}': ` +
          `[${authorIds.join(', ')}] in audit ${auditRunId}`,
        );

        // Record collision alert (best-effort)
        // Use LEAST/GREATEST to maintain canonical pair ordering
        const [minId, maxId] = [authorIds[0], authorIds[1]].sort();
        await pool.query(
          `INSERT INTO entity_collisions (entity_a, entity_b, collision_type, severity)
           VALUES ($1, $2, 'author_canonical', $3)
           ON CONFLICT (LEAST(entity_a, entity_b), GREATEST(entity_a, entity_b), collision_type)
           DO UPDATE SET severity = GREATEST(entity_collisions.severity, $3)`,
          [minId, maxId, 3], // severity as number (high=3)
        ).catch(() => undefined);
      }
    }

    // Fetch all publishers linked to citations in this audit
    const { rows: publisherRows } = await pool.query(
      `SELECT DISTINCT cl.publisher_id, p.domain, p.canonical_publisher_id
         FROM citation_ledger cl
         LEFT JOIN publishers p ON cl.publisher_id = p.id
        WHERE cl.audit_run_id = $1 AND cl.publisher_id IS NOT NULL`,
      [auditRunId],
    );

    // Group by canonical_publisher_id to detect collisions
    const pubCanonicalToIds = new Map<string, string[]>();
    for (const row of publisherRows) {
      const publisherId = row.publisher_id as string;
      const canonicalId = row.canonical_publisher_id as string | null;
      if (canonicalId) {
        if (!pubCanonicalToIds.has(canonicalId)) {
          pubCanonicalToIds.set(canonicalId, []);
        }
        const ids = pubCanonicalToIds.get(canonicalId)!;
        if (!ids.includes(publisherId)) {
          ids.push(publisherId);
        }
      }
    }

    // Alert on publisher collisions
    for (const [canonicalId, publisherIds] of pubCanonicalToIds) {
      if (publisherIds.length > 1) {
        console.warn(
          `[cite-ledger-collision] Multiple publisher entities map to canonical '${canonicalId}': ` +
          `[${publisherIds.join(', ')}] in audit ${auditRunId}`,
        );

        // Record collision alert
        const [minId, maxId] = [publisherIds[0], publisherIds[1]].sort();
        await pool.query(
          `INSERT INTO entity_collisions (entity_a, entity_b, collision_type, severity)
           VALUES ($1, $2, 'publisher_canonical', $3)
           ON CONFLICT (LEAST(entity_a, entity_b), GREATEST(entity_a, entity_b), collision_type)
           DO UPDATE SET severity = GREATEST(entity_collisions.severity, $3)`,
          [minId, maxId, 3], // severity as number (high=3)
        ).catch(() => undefined);
      }
    }
  } catch (err) {
    console.warn(
      `[cite-ledger] Collision detection failed for audit ${auditRunId}: ` +
      `${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/**
 * Enforce citation_ledger integrity constraint: every citation must have
 * at least one of (author_id OR publisher_id) if extracted from sources
 * where author/publisher was detectable.
 *
 * Logs warnings for orphaned citations (extracted_signal.entity_refs present
 * but both author_id and publisher_id NULL), flagging potential data quality issues.
 */
async function enforceAuthorPublisherIntegrity(
  auditRunId: string,
): Promise<void> {
  const pool = getPool();

  try {
    // Find citations with entity_refs in extracted_signal but NO author_id and NO publisher_id
    const { rows: orphanedRows } = await pool.query(
      `SELECT id, source_id, extracted_signal
         FROM citation_ledger
        WHERE audit_run_id = $1
          AND author_id IS NULL
          AND publisher_id IS NULL
          AND extracted_signal IS NOT NULL
          AND extracted_signal->'entity_refs' IS NOT NULL
          AND extracted_signal->'entity_refs' <> 'null'::jsonb
          AND extracted_signal->'entity_refs' <> '[]'::jsonb`,
      [auditRunId],
    );

    if (orphanedRows.length > 0) {
      console.warn(
        `[cite-ledger-integrity] Found ${orphanedRows.length} citations with entity_refs but no author/publisher linkage ` +
        `in audit ${auditRunId}. Examples: [${orphanedRows.slice(0, 3).map(r => r.id).join(', ')}]`,
      );
    }
  } catch (err) {
    // Integrity check is best-effort, do not block pipeline
    console.warn(
      `[cite-ledger] Integrity check failed for audit ${auditRunId}: ` +
      `${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

// ─── Full pipeline orchestration ──────────────────────────────────────────────

/**
 * Run the cite-ledger pipeline for an audit:
 *   1. Resolve entity (find or create)
 *   2. Anchor cite ledger + evidence to entity
 *   3. Record drift score (and detect if score dropped >10 points)
 *
 * This is fire-and-forget, errors are logged, not thrown.
 * Pipeline status is persisted directly to audits.result.cite_ledger_pipeline.
 */
export async function runCiteLedgerPipeline(opts: {
  userId: string | null;
  domain: string;
  url: string;
  auditRunId: string;
  score: number;
  evidenceCount: number;
  scoreSource: string;
  brandName?: string;
  // Law 1/2 forensic enforcement (optional, defaults preserve prior behavior).
  includedInLedger?: boolean;
  suitableForScoring?: boolean;
  forensicStatus?: 'FORENSIC' | 'NON_FORENSIC';
  provenance?: 'PRODUCTION' | 'SYNTHETIC';
  syntheticReason?: string;
}): Promise<void> {
  // Law 6 — pick up the active request's trace so the job carries it across
  // the queue boundary into the cite-ledger worker.
  const trace = getTraceContext();
  const jobData: CiteLedgerPipelineJobData = {
    ...opts,
    traceId: trace?.trace_id,
    spanId: trace?.span_id,
    tenantId: trace?.tenant_id ?? opts.userId ?? null,
  };

  await updateAuditPipelineStatus(opts.auditRunId, 'queued', {
    queue: 'bullmq:cite-ledger',
    score: opts.score,
    evidence_count: opts.evidenceCount,
    trace_id: jobData.traceId ?? null,
    forensic_status: opts.forensicStatus ?? null,
    included_in_ledger: opts.includedInLedger ?? true,
  }).catch(() => undefined);

  const queued = await enqueueCiteLedgerPipelineJob(jobData);
  if (queued) return;

  // Redis unavailable, process inline to preserve pipeline behavior.
  await processCiteLedgerPipeline(jobData);
}

export async function processCiteLedgerPipeline(
  opts: CiteLedgerPipelineJobData,
): Promise<void> {
  // Law 6 — bind trace context for the duration of this job so any structured
  // log / downstream call inherits trace_id, span_id, tenant_id, worker_id,
  // audit_id automatically via AsyncLocalStorage.
  const ctx: TraceContext = {
    trace_id: opts.traceId ?? cryptoRandom(),
    span_id: cryptoRandom(),
    audit_id: opts.auditRunId,
    tenant_id: opts.tenantId ?? opts.userId ?? null,
    worker_id: 'cite-ledger-worker',
    started_at: new Date().toISOString(),
  };

  return runWithTraceContext(ctx, async () => {
    return processCiteLedgerPipelineInner(opts);
  });
}

function cryptoRandom(): string {
  // randomUUID is imported at the top of the file. Keep a tiny local fallback so we
  // never throw in the unlikely event the runtime cannot produce a UUID.
  try {
    return randomUUID();
  } catch {
    return `r-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
  }
}

async function processCiteLedgerPipelineInner(
  opts: CiteLedgerPipelineJobData,
): Promise<void> {
  try {
    // ── Law 1/2 enforcement gate ───────────────────────────────────────────
    // If the caller stamped this run as non-forensic OR explicitly flagged
    // it as synthetic / not-suitable-for-scoring / not-included-in-ledger,
    // do NOT write a drift_score row. Surface a deterministic, observable
    // status instead of silently ledgering synthetic data.
    const SYNTHETIC_SCORE_SOURCES = new Set([
      'preview', 'ai_fallback', 'deterministic_fallback',
    ]);
    const scoreSourceIsSynthetic = SYNTHETIC_SCORE_SOURCES.has(opts.scoreSource);
    const includedInLedger = opts.includedInLedger ?? !scoreSourceIsSynthetic;
    const suitableForScoring = opts.suitableForScoring ?? !scoreSourceIsSynthetic;
    const isNonForensic = opts.forensicStatus === 'NON_FORENSIC';
    const isSynthetic = opts.provenance === 'SYNTHETIC' || scoreSourceIsSynthetic;
    if (!includedInLedger || !suitableForScoring || isNonForensic || isSynthetic) {
      await updateAuditPipelineStatus(opts.auditRunId, 'skipped_non_forensic', {
        reason: opts.syntheticReason ?? (
          isNonForensic ? 'NON_FORENSIC: required evidence component missing'
            : isSynthetic ? `SYNTHETIC: ${opts.syntheticReason ?? 'unspecified'}`
              : 'NOT INCLUDED IN LEDGER: caller-flagged'
        ),
        forensic_status: opts.forensicStatus ?? 'NON_FORENSIC',
        provenance: opts.provenance ?? 'SYNTHETIC',
        score_source: opts.scoreSource,
        included_in_ledger: false,
        suitable_for_scoring: false,
        trace_id: opts.traceId ?? null,
      }).catch(() => undefined);
      console.warn(
        `[cite-ledger] SKIP non-forensic/synthetic write: audit=${opts.auditRunId} ` +
        `score_source=${opts.scoreSource} provenance=${opts.provenance ?? 'SYNTHETIC'} ` +
        `forensic_status=${opts.forensicStatus ?? 'NON_FORENSIC'}`,
      );
      return;
    }

    await updateAuditPipelineStatus(opts.auditRunId, 'processing', {
      mode: 'inline',
      score: opts.score,
      evidence_count: opts.evidenceCount,
      trace_id: opts.traceId ?? null,
    }).catch(() => undefined);

    // Enrich the active trace with audit_id (best-effort — already set above
    // when we bound the context, but keep this for downstream callers that
    // may inspect getTraceContext()).
    enrichTraceContext({ audit_id: opts.auditRunId });

    // 1. Resolve entity
    const entityId = await resolveEntity(
      opts.userId,
      opts.domain,
      opts.brandName,
    );

    // 2. Anchor existing cite_ledger + evidence rows to this entity
    await anchorCiteLedgerToEntity(opts.auditRunId, entityId);
    await anchorEvidenceToEntity(opts.auditRunId, entityId);

    // 2a. CITE LEDGER moat — link authors and publishers to citation ledger entries
    // Parses entity_refs from extracted_signal and resolves author/publisher entities.
    await linkAuthorsAndPublishersToCiteLedger(opts.auditRunId, opts.userId);

    // 2a-i. CITE LEDGER moat — detect author/publisher collisions
    // Identifies when multiple author_ids or publisher_ids map to same canonical entity.
    await detectAuthorPublisherCollisions(opts.auditRunId);

    // 2a-ii. CITE LEDGER moat — enforce integrity constraints
    // Flags citations with entity_refs but no author/publisher linkage.
    await enforceAuthorPublisherIntegrity(opts.auditRunId);

    // 2b. Law 7 — alias capture. Record the surface names this audit observed
    // (brand name + URL host) as entity_variants so the canonical entity
    // accumulates its alias set over time (e.g. "Nova AI" / "NovaAI" /
    // nova.ai → one canonical ent-{domain}). Identity metadata only — this
    // never touches the deterministic score (no-drift safe). Dupes are
    // skipped via ON CONFLICT DO NOTHING inside upsertEntityVariant.
    try {
      const surfaceNames = new Set<string>();
      if (opts.brandName && opts.brandName.trim()) surfaceNames.add(opts.brandName.trim());
      try {
        const host = new URL(opts.url).hostname.replace(/^www\./, '');
        if (host) surfaceNames.add(host);
      } catch { /* opts.url may be a bare domain; fall through */ }
      if (opts.domain && opts.domain.trim()) surfaceNames.add(opts.domain.trim().replace(/^www\./, ''));
      for (const surfaceName of surfaceNames) {
        await upsertEntityVariant(entityId, {
          surface_name: surfaceName,
          source_url: opts.url,
          confidence: 0.9,
        }).catch(() => undefined);
      }
    } catch { /* variant capture is best-effort, never blocks the pipeline */ }

    // 3. Query prior drift scores before writing the current snapshot.
    const pool = getPool();
    const { rows: priorRows } = await pool.query<{ score: number }>(
      `SELECT score
         FROM drift_scores
        WHERE entity_id = $1
        ORDER BY computed_at DESC
        LIMIT 3`,
      [entityId],
    );
    const priorAverage =
      priorRows.length > 0
        ? priorRows.reduce((sum, row) => sum + Number(row.score || 0), 0) / priorRows.length
        : null;

    // 4. Record drift score snapshot and persist drift_delta.
    const driftDelta = await recordDriftScore(
      entityId,
      opts.score,
      opts.evidenceCount,
      opts.scoreSource,
    );

    // 5. Persist drift warning to audit JSON when score dropped significantly.
    if (priorAverage !== null && opts.score < priorAverage - 10) {
      const computedDelta = Number((opts.score - priorAverage).toFixed(1));
      await appendDriftWarningToAudit(opts.auditRunId, {
        entityId,
        currentScore: opts.score,
        priorAverage: Number(priorAverage.toFixed(1)),
        driftDelta: computedDelta,
      }).catch(() => undefined);

      console.warn(
        `[cite-ledger] Drift warning: entity=${entityId}, score dropped ${Math.abs(computedDelta).toFixed(1)} points (audit=${opts.auditRunId})`,
      );
    }

    await updateAuditPipelineStatus(opts.auditRunId, 'completed', {
      entity_id: entityId,
      drift_delta: driftDelta,
      evidence_count: opts.evidenceCount,
    }).catch(() => undefined);

    console.log(
      `[cite-ledger] Pipeline complete: entity=${entityId}, audit=${opts.auditRunId}, score=${opts.score}, drift=${driftDelta !== null ? driftDelta.toFixed(1) : 'N/A'}`,
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    await updateAuditPipelineStatus(opts.auditRunId, 'failed', {
      error: msg,
    }).catch(() => undefined);
    console.error(`[cite-ledger] Pipeline error: audit=${opts.auditRunId}, ${msg}`);
  }
}

// ─── Evidence-only score derivation (matches Worker spec) ─────────────────────

/**
 * Compute score strictly from evidence count.
 * If evidenceCount <= 0, score is always 0 (hard guard).
 */
export function computeEvidenceScore(evidenceCount: number): number {
  if (evidenceCount <= 0) return 0;
  return Math.min(100, evidenceCount * 5);
}

// ─── Deterministic evidence hash (matches Worker cryptoId) ────────────────────

/**
 * Generate a deterministic cite-ledger evidence ID.
 * Uses SHA-256 for collision resistance (Worker spec used djb2, we upgrade).
 */
export function citeLedgerHash(input: string): string {
  return 'ev_' + createHash('sha256').update(input).digest('hex').slice(0, 12);
}

// ─── Evidence-remediation link recording (Phase 2 BRAG chain) ─────────────────

/**
 * Record a link between a cite-ledger evidence entry and a fixpack remediation.
 * Updates audit_evidence.remediation_id and sets remediation_status = 'awaiting_fix'.
 * Called from the cite-ledger pipeline after a fixpack is applied.
 *
 * This is the Phase 2 integration point: evidence → fixpack → PR → verification.
 */
export async function recordEvidenceRemediationLink(
  evidenceId: string,
  remediationId: string,
): Promise<void> {
  const pool = getPool();
  try {
    await pool.query(
      `UPDATE audit_evidence
          SET remediation_id = $1::uuid,
              remediation_status = 'awaiting_fix'
        WHERE (id::text = $2 OR evidence_id = $2)
          AND remediation_id IS NULL`,
      [remediationId, evidenceId],
    );
  } catch (err) {
    console.warn(
      `[cite-ledger] recordEvidenceRemediationLink failed: evidence_id=${evidenceId} remediation_id=${remediationId} ` +
      `error=${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

// ─── Unified citation ledger write (Truth Contract) ───────────────────────────

/**
 * Create a canonical evidence row in citation_ledger.
 *
 * Compatibility note: the public service method keeps the AuditEvidenceEntry
 * return shape while persisting to the unified immutable citation_ledger table.
 */
function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function normalizeLedgerSourceType(input: unknown): CiteLedgerSourceType {
  const raw = String(input || '').toLowerCase();
  if (raw === 'pdf' || raw === 'api' || raw === 'social' || raw === 'news' || raw === 'web') return raw;
  if (raw.includes('mention')) return 'social';
  if (raw.includes('serp') || raw.includes('citation') || raw.includes('trust') || raw.includes('entity')) return 'web';
  if (raw.includes('ai') || raw.includes('rule')) return 'api';
  return 'web';
}

function parseJsonValue<T>(value: unknown, fallback: T): T {
  if (value == null) return fallback;
  if (typeof value !== 'string') return value as T;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function normalizeConfidence(value: unknown): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.min(1, numeric));
}

async function ensureLedgerScanId(db: PoolClient | ReturnType<typeof getPool>, auditId: string, url: string): Promise<string> {
  if (isUuid(auditId)) {
    const existing = await db.query(`SELECT id FROM scan_runs WHERE id = $1 OR audit_id = $1 LIMIT 1`, [auditId]);
    if (existing.rows[0]?.id) return existing.rows[0].id;
  }

  const domain = (() => {
    try {
      return new URL(url).hostname;
    } catch {
      return 'unknown.local';
    }
  })();

  let auditUuid: string | null = null;
  if (isUuid(auditId)) {
    const auditExists = await db.query(`SELECT 1 FROM audits WHERE id = $1 LIMIT 1`, [auditId]);
    auditUuid = auditExists.rows[0] ? auditId : null;
  }

  const { rows } = await db.query(
    `INSERT INTO scan_runs (audit_id, url, domain, status)
     VALUES ($1, $2, $3, 'running')
     RETURNING id`,
    [auditUuid, url, domain],
  );
  return rows[0].id;
}

export async function createAuditEvidenceEntry(
  client: PoolClient | null,
  input: Omit<AuditEvidenceEntry, 'id' | 'raw_evidence_hash' | 'ledger_hash' | 'created_at' | 'updated_at'>,
): Promise<AuditEvidenceEntry> {
  const pool = getPool();
  const db = client ?? pool;
  const metadata = input.source_metadata || {};
  const scanId = await ensureLedgerScanId(db, input.audit_id, input.url);
  const sourceType = normalizeLedgerSourceType(metadata.source_type || input.source_type);
  const model = String(metadata.model || metadata.provider || input.source_type || 'unknown');
  const rawEvidence = String(input.raw_evidence || '').trim();
  if (!rawEvidence) {
    throw new Error('citation_ledger raw_evidence is required');
  }

  const queryText = String(metadata.query || metadata.prompt || input.extracted_signal || 'unattributed evidence query');
  const queryRes = await db.query(
    `INSERT INTO scan_queries (scan_id, query, query_type, priority)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [scanId, queryText, String(metadata.query_type || input.source_type), Number(metadata.priority || 0)],
  );
  const queryId = queryRes.rows[0].id as string;

  const domain = (() => {
    try {
      return new URL(input.url).hostname;
    } catch {
      return String(metadata.domain || 'unknown.local');
    }
  })();
  const sourceRes = await db.query(
    `INSERT INTO sources (domain, url, source_type)
     VALUES ($1, $2, $3)
     ON CONFLICT (url) DO UPDATE SET domain = EXCLUDED.domain, source_type = EXCLUDED.source_type
     RETURNING id`,
    [domain, input.url, sourceType],
  );
  const sourceId = sourceRes.rows[0].id as string;

  const extractedSignal = {
    signal: input.extracted_signal,
    source_metadata: metadata,
    confidence_basis: input.confidence_basis,
    interpretation: input.interpretation,
    entity_refs: input.entity_refs || [],
    related_findings: input.related_findings || [],
    tags: input.tags || [],
    audit_id: input.audit_id,
    url: input.url,
  };

  const rowWithoutLedgerHash: Omit<CiteLedgerInsert, 'ledger_hash'> = {
    scan_id: scanId,
    query_id: queryId,
    source_id: sourceId,
    source_type: sourceType,
    position: Number.isFinite(Number(metadata.position)) ? Number(metadata.position) : 0,
    mentioned: metadata.mentioned == null ? true : Boolean(metadata.mentioned),
    cited: metadata.cited == null ? true : Boolean(metadata.cited),
    context: input.interpretation || input.confidence_basis || null,
    sentiment:
      metadata.sentiment === 'positive' || metadata.sentiment === 'neutral' || metadata.sentiment === 'negative'
        ? metadata.sentiment
        : null,
    confidence: normalizeConfidence(input.confidence_score),
    model,
    raw_evidence: rawEvidence,
    extracted_signal: extractedSignal,
    evidence_hash: computeEvidenceHash(rawEvidence),
  };
  const ledgerHash = computeLedgerHash(rowWithoutLedgerHash);

  const { rows } = await db.query(
    `INSERT INTO citation_ledger (
      scan_id, query_id, source_id, source_type, position, mentioned, cited, context, sentiment,
      confidence, model, raw_evidence, extracted_signal, evidence_hash, ledger_hash
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15)
    RETURNING *`,
    [
      rowWithoutLedgerHash.scan_id,
      rowWithoutLedgerHash.query_id,
      rowWithoutLedgerHash.source_id,
      rowWithoutLedgerHash.source_type,
      rowWithoutLedgerHash.position,
      rowWithoutLedgerHash.mentioned,
      rowWithoutLedgerHash.cited,
      rowWithoutLedgerHash.context,
      rowWithoutLedgerHash.sentiment,
      rowWithoutLedgerHash.confidence,
      rowWithoutLedgerHash.model,
      rowWithoutLedgerHash.raw_evidence,
      JSON.stringify(rowWithoutLedgerHash.extracted_signal),
      rowWithoutLedgerHash.evidence_hash,
      ledgerHash,
    ],
  );

  const row = rows[0];
  // Invalidate public metrics cache (best-effort, non-blocking)
  void import('./publicMetricsService.js').then((m) => { try { m.PublicMetricsService.invalidate(); } catch {} }).catch(() => {});

  return {
    id: row.id,
    url: input.url,
    audit_id: input.audit_id,
    source_type: input.source_type,
    source_metadata: metadata,
    raw_evidence: row.raw_evidence,
    raw_evidence_hash: row.evidence_hash,
    extracted_signal: input.extracted_signal,
    confidence_score: Number(row.confidence),
    confidence_basis: input.confidence_basis,
    interpretation: input.interpretation,
    entity_refs: input.entity_refs || [],
    related_findings: input.related_findings || [],
    tags: input.tags || [],
    ledger_hash: row.ledger_hash,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updated_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  } as AuditEvidenceEntry;
}

/**
 * Retrieve unified citation_ledger evidence rows for a given audit, ordered by write time.
 */
const EVIDENCE_LOOKUP_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getAuditEvidenceEntries(auditId: string): Promise<AuditEvidenceEntry[]> {
  // The id may be an audits.id or a scan_runs.id. Both columns are UUID, so a
  // non-UUID id can match nothing; skip the query instead of letting the
  // ::uuid cast throw.
  const lookupId = String(auditId || '').trim();
  if (!EVIDENCE_LOOKUP_UUID_RE.test(lookupId)) return [];
  const pool = getPool();
  // One untyped parameter compared to both a uuid column and a text
  // expression makes Postgres infer $1 as uuid and then fail with
  // "operator does not exist: text = uuid" on every call, which 500'd
  // /api/cite-ledger/audit/:id/projection and /public-view. Cast explicitly.
  const { rows } = await pool.query(
    `SELECT cl.id, cl.raw_evidence, cl.evidence_hash, cl.extracted_signal, cl.confidence,
            cl.context, cl.source_type AS ledger_source_type, cl.ledger_hash, cl.created_at,
            sq.query, sq.query_type, s.url, s.domain, sr.audit_id, sr.id AS scan_id, cl.model,
            cl.position, cl.mentioned, cl.cited, cl.sentiment
       FROM citation_ledger cl
       JOIN scan_runs sr ON sr.id = cl.scan_id
       JOIN scan_queries sq ON sq.id = cl.query_id
       JOIN sources s ON s.id = cl.source_id
      WHERE sr.audit_id = $1::uuid OR sr.id = $1::uuid
      ORDER BY cl.created_at ASC
      LIMIT 200`,
    [lookupId],
  );

  return rows.map((row: Record<string, unknown>) => {
    const extracted = parseJsonValue<Record<string, unknown>>(row.extracted_signal, {});
    const metadata = parseJsonValue<Record<string, unknown>>(extracted.source_metadata, {});
    const sourceType = String(metadata.legacy_source_type || metadata.engine_source_type || extracted.source_type || row.ledger_source_type || 'citation_engine') as AuditEvidenceEntry['source_type'];
    const entityRefs = parseJsonValue<Array<{ name: string; type: string }>>(extracted.entity_refs, []);
    return {
      id: row.id as string,
      url: String(row.url || ''),
      audit_id: auditId,
      source_type: sourceType,
      source_metadata: {
        ...metadata,
        ledger_source_type: row.ledger_source_type,
        query: row.query,
        query_type: row.query_type,
        domain: row.domain,
        scan_id: row.scan_id,
        model: row.model,
        position: row.position,
        mentioned: row.mentioned,
        cited: row.cited,
        sentiment: row.sentiment,
      },
      raw_evidence: String(row.raw_evidence || ''),
      raw_evidence_hash: String(row.evidence_hash || ''),
      extracted_signal: String(extracted.signal || row.query || ''),
      confidence_score: Number(row.confidence || 0),
      confidence_basis: String(extracted.confidence_basis || ''),
      interpretation: String(extracted.interpretation || row.context || ''),
      entity_refs: entityRefs,
      related_findings: parseJsonValue<unknown[]>(extracted.related_findings, []),
      tags: parseJsonValue<unknown[]>(extracted.tags, []),
      ledger_hash: String(row.ledger_hash || ''),
      created_at: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at || ''),
      updated_at: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at || ''),
    } as AuditEvidenceEntry;
  });
}


function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function roundImpact(value: number): number {
  return Math.round(value * 10) / 10;
}

function hashChain(prevHash: string, rawEvidenceHash: string): string {
  return createHash('sha256').update(`${prevHash}${rawEvidenceHash}`).digest('hex');
}

function toPublicLocation(entry: AuditEvidenceEntry): string {
  const heading = typeof entry.source_metadata?.section_heading === 'string'
    ? String(entry.source_metadata.section_heading)
    : '';
  const page = typeof entry.source_metadata?.page === 'string'
    ? String(entry.source_metadata.page)
    : '';
  const location = [entry.source_type, heading, page].filter(Boolean).join(' / ');
  return location || entry.source_type;
}

function redactEvidence(entry: AuditEvidenceEntry, redactionLevel: PublicLedgerRedactionLevel): string {
  const sourceText = String(entry.raw_evidence || entry.extracted_signal || '').replace(/\s+/g, ' ').trim();
  if (!sourceText) return '';
  const maxLength = redactionLevel === 'strict' ? 96 : 180;
  return sourceText.length > maxLength ? `${sourceText.slice(0, maxLength)}...` : sourceText;
}

function normalizeEntityId(name: string): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'unknown_entity';
}

function safeParseAuditResult(result: unknown): Record<string, unknown> {
  if (result && typeof result === 'object') return result as Record<string, unknown>;
  if (typeof result !== 'string') return {};
  try {
    const parsed = JSON.parse(result);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function buildEvidenceRef(entry: AuditEvidenceEntry): EvidenceRef {
  const locationParts: string[] = [entry.source_type];
  const heading = typeof entry.source_metadata?.section_heading === 'string'
    ? entry.source_metadata.section_heading
    : null;
  const page = typeof entry.source_metadata?.page === 'string' ? entry.source_metadata.page : null;
  if (heading) locationParts.push(heading);
  if (page) locationParts.push(page);

  return {
    type: entry.source_type === 'ai_provider' ? 'ai_chunk' : 'source_chunk',
    id: entry.id,
    excerpt: String(entry.raw_evidence || entry.extracted_signal || '').slice(0, 240),
    location: locationParts.join(' / '),
  };
}

type AuditProjectionRow = {
  audit_id: string;
  url: string;
  visibility_score: number | null;
  result: unknown;
  scan_id: string | null;
};

type ClaimProjectionRow = {
  id: string;
  canonical_name: string | null;
  subject_id: string | null;
  predicate: string | null;
  object_value: string | null;
  confidence: number | null;
  domain_authority: number | null;
  source_url: string | null;
  created_at: string | null;
};

function buildExternalEvidenceRef(claim: ClaimProjectionRow): EvidenceRef {
  return {
    type: 'external_url',
    id: claim.id,
    excerpt: String(claim.object_value || claim.predicate || 'external citation').slice(0, 240),
    location: String(claim.source_url || 'external_source'),
  };
}

function lexicalSimilarity(entityName: string, aiEntries: AuditEvidenceEntry[]): number {
  const needle = String(entityName || '').trim().toLowerCase();
  if (!needle || aiEntries.length === 0) return 0;

  let best = 0;
  const needleTokens = needle.split(/\s+/).filter(Boolean);

  for (const entry of aiEntries) {
    const haystack = `${entry.raw_evidence} ${entry.extracted_signal}`.toLowerCase();
    if (haystack.includes(needle)) return 1;

    const tokenHits = needleTokens.filter((token) => haystack.includes(token)).length;
    if (needleTokens.length > 0) {
      best = Math.max(best, tokenHits / needleTokens.length);
    }
  }

  return clampUnit(best);
}

function pushCount(
  counts: Partial<Record<EvidenceLedgerClaimType, number>>,
  claimType: EvidenceLedgerClaimType,
): void {
  counts[claimType] = Number(counts[claimType] || 0) + 1;
}

export async function getEvidenceLedgerProjectionForAudit(
  auditId: string,
): Promise<EvidenceLedgerProjection | null> {
  const pool = getPool();
  const auditResult = await pool.query<AuditProjectionRow>(
    `SELECT a.id AS audit_id, a.url, a.visibility_score, a.result, s.id AS scan_id
     FROM audits a
     LEFT JOIN scans s ON s.audit_id = a.id
     WHERE a.id = $1
     ORDER BY s.created_at DESC NULLS LAST
     LIMIT 1`,
    [auditId],
  );

  if (!auditResult.rowCount || !auditResult.rows[0]) return null;

  const audit = auditResult.rows[0];
  const parsedResult = safeParseAuditResult(audit.result);
  const evidenceEntries = await getAuditEvidenceEntries(auditId);
  const claimRows = audit.scan_id
    ? (
      await pool.query<ClaimProjectionRow>(
        `SELECT c.id,
                  e.canonical_name,
                  c.subject_id,
                  c.predicate,
                  c.object_value,
                  c.confidence,
                  c.domain_authority,
                  c.source_url,
                  c.created_at::text
           FROM claims c
           LEFT JOIN graph_entities e ON e.id = c.subject_id
           WHERE c.scan_id = $1
           ORDER BY c.created_at ASC
           LIMIT 200`,
        [audit.scan_id],
      )
    ).rows
    : [];

  const entries: EvidenceLedgerEntry[] = [];
  const seenIds = new Set<string>();
  const detectedEntityMap = new Map<string, AuditEvidenceEntry[]>();
  const aiEntries = evidenceEntries.filter((entry) => entry.source_type === 'ai_provider');
  const citationEntries = evidenceEntries.filter((entry) => entry.source_type === 'citation_engine');

  for (const entry of evidenceEntries) {
    for (const entityRef of entry.entity_refs || []) {
      const name = String(entityRef?.name || '').trim();
      if (!name) continue;
      const bucket = detectedEntityMap.get(name) || [];
      bucket.push(entry);
      detectedEntityMap.set(name, bucket);
    }
  }

  for (const [entityName, sourceEntries] of detectedEntityMap.entries()) {
    const avgConfidence = clampUnit(
      sourceEntries.reduce((sum, entry) => sum + Number(entry.confidence_score || 0), 0) /
      Math.max(1, sourceEntries.length),
    );
    const entryId = `ledger:${auditId}:entity-detected:${normalizeEntityId(entityName)}`;
    if (!seenIds.has(entryId)) {
      seenIds.add(entryId);
      entries.push({
        id: entryId,
        scanId: audit.scan_id,
        auditId,
        entityId: normalizeEntityId(entityName),
        entityName,
        claimType: 'ENTITY_DETECTED',
        claim: `${entityName} detected in source-backed evidence`,
        evidenceRefs: sourceEntries.slice(0, 3).map(buildEvidenceRef),
        computation: {
          similarityScore: avgConfidence,
          threshold: 0.75,
          matchType: avgConfidence >= 0.75 ? 'direct' : 'weak',
          weightingFactors: {
            evidenceCount: sourceEntries.length,
            avgConfidence,
          },
        },
        result: {
          status: avgConfidence >= 0.75 ? 'pass' : 'partial',
          impactScore: roundImpact(2 + sourceEntries.length * avgConfidence * 4),
        },
        confidence: avgConfidence,
        timestamp: sourceEntries[0]?.created_at || new Date().toISOString(),
      });
    }

    const similarityScore = lexicalSimilarity(entityName, aiEntries);
    if (similarityScore < 0.75) {
      const claimType: EvidenceLedgerClaimType = similarityScore <= 0.1 ? 'ENTITY_MISSING' : 'ENTITY_DISTORTED';
      const mismatchId = `ledger:${auditId}:${claimType.toLowerCase()}:${normalizeEntityId(entityName)}`;
      if (!seenIds.has(mismatchId)) {
        seenIds.add(mismatchId);
        const evidenceRefs = [...sourceEntries.slice(0, 2).map(buildEvidenceRef)];
        if (aiEntries[0]) evidenceRefs.push(buildEvidenceRef(aiEntries[0]));
        entries.push({
          id: mismatchId,
          scanId: audit.scan_id,
          auditId,
          entityId: normalizeEntityId(entityName),
          entityName,
          claimType,
          claim:
            claimType === 'ENTITY_MISSING'
              ? `${entityName} is present in source evidence but absent from AI interpretation`
              : `${entityName} is present in source evidence but distorted in AI interpretation`,
          evidenceRefs,
          computation: {
            similarityScore,
            threshold: 0.75,
            matchType: claimType === 'ENTITY_MISSING' ? 'missing' : 'distorted',
            weightingFactors: {
              sourceEvidenceCount: sourceEntries.length,
              aiEvidenceCount: aiEntries.length,
            },
          },
          result: {
            status: claimType === 'ENTITY_MISSING' ? 'fail' : 'partial',
            impactScore: roundImpact(-(0.75 - similarityScore) * 14),
          },
          confidence: roundImpact(Math.max(0.45, 1 - similarityScore)),
          timestamp: aiEntries[0]?.created_at || sourceEntries[0]?.created_at || new Date().toISOString(),
        });
      }
    }
  }

  if (citationEntries.length === 0 && detectedEntityMap.size > 0) {
    entries.push({
      id: `ledger:${auditId}:citation-missing`,
      scanId: audit.scan_id,
      auditId,
      claimType: 'CITATION_MISSING',
      claim: 'No citation evidence was captured for this audit projection',
      evidenceRefs: evidenceEntries.slice(0, 2).map(buildEvidenceRef),
      computation: {
        threshold: 0.75,
        matchType: 'missing',
        weightingFactors: {
          detectedEntities: detectedEntityMap.size,
        },
      },
      result: {
        status: 'fail',
        impactScore: -8,
      },
      confidence: 0.72,
      timestamp: evidenceEntries[0]?.created_at || new Date().toISOString(),
    });
  }

  for (const citationEntry of citationEntries) {
    const present = Number(citationEntry.confidence_score || 0) >= 0.75;
    entries.push({
      id: `ledger:${auditId}:${present ? 'citation-present' : 'citation-weak'}:${citationEntry.id}`,
      scanId: audit.scan_id,
      auditId,
      claimType: present ? 'CITATION_PRESENT' : 'CITATION_WEAK',
      claim: present
        ? 'Citation evidence cleared the readiness threshold'
        : 'Citation evidence exists but remains below the readiness threshold',
      evidenceRefs: [buildEvidenceRef(citationEntry)],
      computation: {
        similarityScore: clampUnit(Number(citationEntry.confidence_score || 0)),
        threshold: 0.75,
        matchType: present ? 'direct' : 'weak',
      },
      result: {
        status: present ? 'pass' : 'partial',
        impactScore: present ? roundImpact(4 + Number(citationEntry.confidence_score || 0) * 4) : -3,
      },
      confidence: clampUnit(Number(citationEntry.confidence_score || 0)),
      timestamp: citationEntry.created_at,
    });
  }

  const parsedStructureSignals = evidenceEntries.filter(
    (entry) => entry.source_type === 'trust_layer' || entry.source_type === 'rule_engine',
  );
  if (parsedStructureSignals.length > 0) {
    const avgStructureConfidence = clampUnit(
      parsedStructureSignals.reduce((sum, entry) => sum + Number(entry.confidence_score || 0), 0) /
      parsedStructureSignals.length,
    );
    entries.push({
      id: `ledger:${auditId}:structure-parsed`,
      scanId: audit.scan_id,
      auditId,
      claimType: 'STRUCTURE_PARSED',
      claim: 'Structural signals were parsed into evidence-backed machine-readable entries',
      evidenceRefs: parsedStructureSignals.slice(0, 3).map(buildEvidenceRef),
      computation: {
        similarityScore: avgStructureConfidence,
        threshold: 0.6,
        matchType: 'parsed',
        weightingFactors: {
          parsedSignals: parsedStructureSignals.length,
        },
      },
      result: {
        status: avgStructureConfidence >= 0.6 ? 'pass' : 'partial',
        impactScore: roundImpact(2 + avgStructureConfidence * 3),
      },
      confidence: avgStructureConfidence,
      timestamp: parsedStructureSignals[0]?.created_at || new Date().toISOString(),
    });
  }

  // Deterministic scoring guard:
  // never allow model-provided score fields to drive ledger score components.
  const numericScoreFields: Array<[string, number]> = [];
  const deterministicOverall = Number(audit.visibility_score);
  const overallScore = Number.isFinite(deterministicOverall) ? deterministicOverall : 0;
  numericScoreFields.push(['overall', overallScore]);

  for (const [component, value] of numericScoreFields) {
    entries.push({
      id: `ledger:${auditId}:score:${component}`,
      scanId: audit.scan_id,
      auditId,
      claimType: 'SCORE_COMPONENT',
      claim: component === 'overall' ? 'Overall visibility score derived from ledger impact' : `Score component: ${component}`,
      evidenceRefs: claimRows.slice(0, 2).map(buildExternalEvidenceRef),
      computation: {
        matchType: 'aggregate',
        weightingFactors: {
          componentValue: value,
          claimCount: claimRows.length,
          evidenceCount: evidenceEntries.length,
        },
      },
      result: {
        status: value >= 70 ? 'pass' : value >= 45 ? 'partial' : 'fail',
        impactScore: roundImpact(component === 'overall' ? value - 50 : (value - 50) / 4),
      },
      confidence: clampUnit(component === 'overall' ? 0.92 : 0.78),
      timestamp: new Date().toISOString(),
    });
  }

  const claimTypeCounts: Partial<Record<EvidenceLedgerClaimType, number>> = {};
  let positiveImpact = 0;
  let negativeImpact = 0;
  for (const entry of entries) {
    pushCount(claimTypeCounts, entry.claimType);
    if (entry.result.impactScore >= 0) positiveImpact += entry.result.impactScore;
    else negativeImpact += entry.result.impactScore;
  }

  const entitySummaryMap = new Map<string, { entityName: string; entryIds: string[]; netImpactScore: number; strongestClaimType: EvidenceLedgerClaimType; strongestAbsImpact: number }>();
  for (const entry of entries) {
    if (!entry.entityId || !entry.entityName) continue;
    const current = entitySummaryMap.get(entry.entityId) || {
      entityName: entry.entityName,
      entryIds: [],
      netImpactScore: 0,
      strongestClaimType: entry.claimType,
      strongestAbsImpact: 0,
    };
    current.entryIds.push(entry.id);
    current.netImpactScore = roundImpact(current.netImpactScore + entry.result.impactScore);
    const absImpact = Math.abs(entry.result.impactScore);
    if (absImpact >= current.strongestAbsImpact) {
      current.strongestAbsImpact = absImpact;
      current.strongestClaimType = entry.claimType;
    }
    entitySummaryMap.set(entry.entityId, current);
  }

  return {
    auditId,
    scanId: audit.scan_id,
    url: audit.url,
    generatedAt: new Date().toISOString(),
    entries,
    entities: [...entitySummaryMap.entries()].map(([entityId, value]) => ({
      entityId,
      entityName: value.entityName,
      entryIds: value.entryIds,
      netImpactScore: value.netImpactScore,
      strongestClaimType: value.strongestClaimType,
    })),
    totals: {
      entryCount: entries.length,
      evidenceCount: evidenceEntries.length,
      positiveImpact: roundImpact(positiveImpact),
      negativeImpact: roundImpact(negativeImpact),
      netImpact: roundImpact(positiveImpact + negativeImpact),
      claimTypeCounts,
    },
  };
}

export async function getPublicLedgerViewForAudit(
  auditId: string,
  redactionLevel: PublicLedgerRedactionLevel = 'balanced',
): Promise<PublicLedgerView | null> {
  const entries = await getAuditEvidenceEntries(auditId);
  if (!entries.length) return null;

  const sourceTypeCounts: Partial<Record<AuditEvidenceEntry['source_type'], number>> = {};
  let confidenceAccumulator = 0;
  let chainValid = true;

  const publicEntries: PublicLedgerEntry[] = entries.map((entry, index) => {
    const previousLedgerHash = index > 0 ? entries[index - 1]?.ledger_hash || null : null;
    const derivedLedgerHash = hashChain(previousLedgerHash || '0'.repeat(64), entry.raw_evidence_hash);
    const entryChainValid = derivedLedgerHash === entry.ledger_hash;
    if (!entryChainValid) chainValid = false;

    sourceTypeCounts[entry.source_type] = Number(sourceTypeCounts[entry.source_type] || 0) + 1;
    confidenceAccumulator += Number(entry.confidence_score || 0);

    return {
      id: entry.id,
      auditId: entry.audit_id,
      sourceType: entry.source_type,
      extractedSignal: entry.extracted_signal,
      confidenceScore: Number(entry.confidence_score || 0),
      tags: Array.isArray(entry.tags) ? entry.tags : [],
      createdAt: entry.created_at,
      redactedEvidence: {
        excerpt: redactEvidence(entry, redactionLevel),
        sourceLocation: toPublicLocation(entry),
        entityRefs: Array.isArray(entry.entity_refs)
          ? entry.entity_refs.map((entity) => ({
            name: String(entity?.name || '').slice(0, 120),
            type: String(entity?.type || '').slice(0, 60),
          }))
          : [],
      },
      proof: {
        rawEvidenceHash: entry.raw_evidence_hash,
        ledgerHash: entry.ledger_hash,
        previousLedgerHash,
        derivedLedgerHash,
        chainValid: entryChainValid,
        algorithm: 'sha256',
      },
    };
  });

  return {
    auditId,
    generatedAt: new Date().toISOString(),
    redactionLevel,
    verification: {
      algorithm: 'sha256',
      chainValid,
      entriesVerified: publicEntries.length,
      latestLedgerHash: publicEntries[publicEntries.length - 1]?.proof.ledgerHash || null,
    },
    totals: {
      entries: publicEntries.length,
      sourceTypeCounts,
      averageConfidence:
        publicEntries.length > 0 ? Number((confidenceAccumulator / publicEntries.length).toFixed(4)) : 0,
    },
    entries: publicEntries,
  };
}
