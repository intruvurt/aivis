/**
 * graphIngestionService.ts
 *
 * Node-side orchestrator for the graph knowledge ingestion pipeline.
 *
 * Responsibilities:
 *   1. Require canonical citation_ledger rows for the scan
 *   2. Call FastAPI /ingest with cite rows, failing closed if unavailable
 *   3. Resolve entities via ANN cosine query (upsert if new)
 *   4. Upsert claim clusters via stored procedure
 *   5. Insert graph claims + entity_mentions linked to citation_ledger.id
 *   6. Batch-generate conflict edges after all claims are inserted
 *
 * NEVER called per-claim, always batch-first.
 * Scan record is the traceability root for everything downstream.
 */

import { getPool } from './postgresql.js';
import { buildPythonEndpoint, getPythonEngineConfig } from '../config/pythonEngine.js';
import httpFetch from '../lib/httpClient.js';
import type { CiteLedgerSourceType, CiteLedgerSentiment } from '../lib/citeLedgerPipeline.js';

const PYTHON_CONFIG = getPythonEngineConfig({ requestTimeoutMs: 60_000 });
const ENTITY_SIMILARITY_THRESHOLD = 0.88; // cosine similarity cutoff for entity merge
const INGEST_TIMEOUT_MS = 30_000;

// Surface the resolved ingest target once at boot so a mispointed
// PYTHON_SERVICE_URL (e.g. the Node API's own /api/python path) shows up
// immediately in deploy logs instead of as a per-scan 404 from our own router.
{
  const ingestUrl = buildPythonEndpoint('/ingest', PYTHON_CONFIG);
  if (/\/api\/python\//.test(ingestUrl)) {
    console.warn(
      `[graphIngestion] PYTHON_SERVICE_URL appears to point at the Node API (${ingestUrl}). ` +
      'Graph ingestion will 404. Set PYTHON_SERVICE_URL to the Python service host ' +
      '(e.g. http://python.railway.internal:3002).',
    );
  } else {
    console.log(`[graphIngestion] Python ingest endpoint: ${ingestUrl}`);
  }
}

function isMissingRelationError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  return e.code === '42P01' || /relation .* does not exist/i.test(String(e.message || ''));
}

// ---------------------------------------------------------------------------
// Types (internal, not exported via shared/types to avoid coupling)
// ---------------------------------------------------------------------------

export interface CiteLedgerRow {
  id: string;
  scan_id: string;
  query_id: string;
  source_id: string;
  source_type: CiteLedgerSourceType;
  position: number;
  mentioned: boolean;
  cited: boolean;
  context: string | null;
  sentiment: CiteLedgerSentiment | null;
  confidence: number | string | null;
  model: string;
  raw_evidence: string;
  extracted_signal: Record<string, unknown> | string | null;
  evidence_hash: string;
  ledger_hash: string;
  created_at?: Date | string;
}

export interface GraphIngestionResult {
  scanId: string;
  entities: number;
  claims: number;
  entityCount: number;
  claimCount: number;
  edgesGenerated: number;
  durationMs: number;
}

// ---------------------------------------------------------------------------
// FastAPI ingest call
// ---------------------------------------------------------------------------

interface IngestResponseChunk {
  index: number;
  text: string;
  embedding: number[];
}

interface IngestResponseEntity {
  name: string;
  type: string;
  embedding: number[];
  source_chunk_index?: number;
  cite_ledger_id?: string;
}

interface IngestResponseMention {
  entity_id?: string;
  entity_name?: string;
  entity_type?: string;
  cite_ledger_id: string;
  claim_text: string;
}

interface IngestResponseClaim {
  subject_name: string;
  predicate: string;
  object_value: string;
  confidence: number;
  source_url: string;
  chunk_index?: number;
  cite_ledger_id?: string;
  extraction_method: string;
  prompt_hash: string;
  validated?: boolean;        // true = LLM confirmed the triple
  subject_inferred?: boolean; // true = subject type didn't match predicate's preferred type
}

interface IngestResponse {
  scan_id: string;
  chunks: IngestResponseChunk[];
  entities: IngestResponseEntity[];
  claims: IngestResponseClaim[];
  mentions?: IngestResponseMention[];
  model_used: string;
  total_chunks: number;
  total_entities: number;
  total_claims: number;
}

async function callPythonIngest(
  scanId: string,
  citeRows: CiteLedgerRow[],
): Promise<IngestResponse> {
  const ingestHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
  if (PYTHON_CONFIG.internalKey) {
    ingestHeaders['Authorization'] = `Bearer ${PYTHON_CONFIG.internalKey}`;
  }
  const resp = await httpFetch(buildPythonEndpoint('/ingest', PYTHON_CONFIG), {
    method: 'POST',
    headers: ingestHeaders,
    body: JSON.stringify({
      scan_id: scanId,
      cite_rows: citeRows,
      internal_key: PYTHON_CONFIG.internalKey,
    }),
    timeoutMs: INGEST_TIMEOUT_MS,
    attempts: 3,
  });

  if (!resp.ok) {
    const msg = await resp.text().catch(() => '');
    throw new Error(
      `[graphIngestion] Python ingest service returned ${resp.status} for scan ${scanId}${msg ? `: ${msg.slice(0, 200)}` : ''}`,
    );
  }

  return (await resp.json()) as IngestResponse;
}

// ---------------------------------------------------------------------------
// Entity resolution (ANN via pgvector, upsert if below threshold)
// ---------------------------------------------------------------------------

/**
 * Resolve an entity name + embedding to a canonical entity UUID.
 * Searches the `graph_entities` table for the nearest neighbor;
 * if similarity is above the threshold, reuse that entity.
 * Otherwise, insert a new row and return its UUID.
 */
async function resolveOrCreateEntity(
  client: import('pg').PoolClient,
  name: string,
  type: string,
  embedding: number[],
): Promise<string> {
  const embeddingLiteral = `[${embedding.join(',')}]`;

  // ANN search: find closest entity within similarity threshold
  const ann = await client.query<{ id: string; similarity: number }>(
    `SELECT id, 1 - (embedding <=> $1::vector) AS similarity
     FROM graph_entities
     ORDER BY embedding <=> $1::vector
     LIMIT 1`,
    [embeddingLiteral],
  );

  if (ann.rows.length > 0 && ann.rows[0].similarity >= ENTITY_SIMILARITY_THRESHOLD) {
    return ann.rows[0].id;
  }

  // New entity, insert and return UUID
  const insert = await client.query<{ id: string }>(
    `INSERT INTO graph_entities (canonical_name, type, embedding)
     VALUES ($1, $2, $3::vector)
     RETURNING id`,
    [name, type, embeddingLiteral],
  );
  return insert.rows[0].id;
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

/**
 * Ingest the entity graph from canonical citation_ledger rows.
 *
 * The citation ledger is the required source of truth: ingestion refuses to run
 * without cite rows, sends those rows to Python, and writes entity_mentions with
 * a non-null FK back to citation_ledger.id plus the immutable evidence_hash.
 */
export async function ingestEntityGraph(
  scanId: string,
  citeRows: CiteLedgerRow[],
): Promise<GraphIngestionResult> {
  const startMs = new Date().getTime();

  if (citeRows.length === 0) {
    throw new Error(`[graphIngestion] Cannot ingest, no cite ledger rows for scan ${scanId}`);
  }

  const citeRowsById = new Map(citeRows.map((row) => [row.id, row]));
  let pyResult: IngestResponse;
  try {
    pyResult = await callPythonIngest(scanId, citeRows);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`[graphIngestion] Python ingest service unavailable for scan ${scanId}: ${msg}`);
  }
  const pool = getPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO scans (id, url, status)
       VALUES ($1, $2, 'running')
       ON CONFLICT (id) DO NOTHING`,
      [scanId, `citation-ledger:${scanId}`],
    );

    const entityNameToUuid = new Map<string, string>();

    for (const ent of pyResult.entities) {
      const uuid = await resolveOrCreateEntity(client, ent.name, ent.type, ent.embedding);
      entityNameToUuid.set(ent.name.toLowerCase(), uuid);
    }

    const insertedClaimIds: string[] = [];

    for (const claim of pyResult.claims) {
      const subjectId = entityNameToUuid.get(claim.subject_name.toLowerCase());
      if (!subjectId) continue;

      if (claim.cite_ledger_id && !citeRowsById.has(claim.cite_ledger_id)) {
        throw new Error(`[graphIngestion] claim references unknown cite_ledger_id ${claim.cite_ledger_id}`);
      }

      if (claim.subject_inferred) {
        console.warn(
          `[graphIngest] subject_inferred=true for ${claim.predicate} on scan ${scanId} ` +
          `(subject="${claim.subject_name}", object="${claim.object_value}"), ` +
          `no org-type entity found in citation evidence; triple subject may be incorrect`,
        );
      }
      if (!claim.validated && claim.extraction_method !== 'regex+llm-validated') {
        console.debug(
          `[graphIngest] unvalidated claim: ${claim.subject_name} → ${claim.predicate} → ` +
          `${claim.object_value} (${claim.extraction_method}, confidence=${claim.confidence})`,
        );
      }

      const clusterResult = await client.query<{ id: string }>(
        `SELECT upsert_claim_cluster($1, $2) AS id`,
        [subjectId, claim.predicate],
      );
      const clusterId = clusterResult.rows[0].id;

      const citeRow = claim.cite_ledger_id ? citeRowsById.get(claim.cite_ledger_id) : null;
      const claimResult = await client.query<{ id: string }>(
        `INSERT INTO claims
           (scan_id, workspace_id, subject_id, predicate, object_value, object_raw, confidence, source_url)
         VALUES ($1, NULL, $2, $3, $4, $4, $5, $6)
         RETURNING id`,
        [
          scanId,
          subjectId,
          claim.predicate,
          claim.object_value,
          claim.confidence,
          citeRow?.raw_evidence || '',
        ],
      );
      const claimId = claimResult.rows[0].id;
      insertedClaimIds.push(claimId);

      await client.query(
        `INSERT INTO cluster_members (cluster_id, claim_id) VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
        [clusterId, claimId],
      );
    }

    const mentionRows: Array<{
      entityId: string;
      citeLedgerId: string;
      evidenceHash: string;
      claimText: string;
    }> = [];

    for (const mention of pyResult.mentions ?? []) {
      const citeRow = citeRowsById.get(mention.cite_ledger_id);
      if (!citeRow) {
        throw new Error(`[graphIngestion] mention references unknown cite_ledger_id ${mention.cite_ledger_id}`);
      }

      let entityId = mention.entity_id || '';
      // Verify the Python-supplied entity_id actually exists in graph_entities.
      // Python may return IDs it generated locally that were never persisted here.
      if (entityId) {
        const exists = await client.query<{ id: string }>(
          `SELECT id FROM graph_entities WHERE id = $1 LIMIT 1`,
          [entityId],
        );
        if (exists.rows.length === 0) entityId = '';
      }
      if (!entityId && mention.entity_name) {
        entityId = entityNameToUuid.get(mention.entity_name.toLowerCase()) || '';
        if (!entityId) {
          entityId = await resolveOrCreateEntity(
            client,
            mention.entity_name,
            mention.entity_type || 'concept',
            zeroEmbedding(),
          );
          entityNameToUuid.set(mention.entity_name.toLowerCase(), entityId);
        }
      }

      if (!entityId) {
        throw new Error(`[graphIngestion] mention missing entity identity for cite_ledger_id ${mention.cite_ledger_id}`);
      }

      mentionRows.push({
        entityId,
        citeLedgerId: citeRow.id,
        evidenceHash: citeRow.evidence_hash,
        claimText: mention.claim_text,
      });
    }

    if (mentionRows.length > 0) {
      const values: unknown[] = [];
      const tuples: string[] = [];
      let param = 1;
      for (const mention of mentionRows) {
        tuples.push(`($${param++}, $${param++}, $${param++}, $${param++}, $${param++})`);
        values.push(mention.entityId, scanId, mention.citeLedgerId, mention.evidenceHash, mention.claimText);
      }

      await client.query(
        `INSERT INTO entity_mentions (entity_id, scan_id, cite_ledger_id, evidence_hash, claim_text)
         VALUES ${tuples.join(', ')}
         ON CONFLICT (cite_ledger_id, entity_id, claim_text) DO NOTHING`,
        values,
      );
    }

    const edgeResult = await client.query<{ edges_written: number }>(
      `SELECT generate_conflict_edges($1) AS edges_written`,
      [scanId],
    );
    const edgesGenerated = Number(edgeResult.rows[0]?.edges_written ?? 0);

    await client.query(`UPDATE scan_runs SET status = 'completed' WHERE id = $1`, [scanId]);
    await client.query(`UPDATE scans SET status = 'complete' WHERE id = $1`, [scanId]);
    await client.query('COMMIT');

    const durationMs = new Date().getTime() - startMs;
    return {
      scanId,
      entities: pyResult.entities.length,
      claims: mentionRows.length,
      entityCount: pyResult.entities.length,
      claimCount: mentionRows.length,
      edgesGenerated,
      durationMs,
    };
  } catch (err: unknown) {
    await client.query('ROLLBACK').catch(() => undefined);
    if (isMissingRelationError(err)) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`[graphIngestion] Required graph schema unavailable for scan ${scanId}: ${msg}`);
    }
    throw err;
  } finally {
    client.release();
  }
}

function zeroEmbedding(): number[] {
  return Array.from({ length: 768 }, () => 0);
}

export const runGraphIngestion = ingestEntityGraph;
