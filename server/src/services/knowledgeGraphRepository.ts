/**
 * knowledgeGraphRepository.ts
 *
 * Typed repository layer for the AiVIS Cite Ledger knowledge graph tables.
 *
 * Provides five canonical access functions that wrap the underlying
 * pg pool with proper typings and consistent error handling.
 * These are intentionally thin , business logic lives in the calling
 * service (graphIngestionService, graphResolutionService, etc.).
 *
 * Tables touched: scans, entities, claims, claim_clusters,
 *                 cluster_members, resolutions, entity_edges
 */

import { getPool, isDatabaseAvailable } from './postgresql.js';
import type { PoolClient } from 'pg';

// ---------------------------------------------------------------------------
// Row types (DB-column names, snake_case)
// ---------------------------------------------------------------------------

export interface ScanRow {
    id: string;
    audit_id: string | null;
    workspace_id: string | null;
    url: string;
    status: 'running' | 'complete' | 'failed';
    execution_class: 'observer' | 'starter' | 'alignment' | 'signal';
    model_count: number;
    triple_check: boolean;
    created_at: string;
}

export interface ClaimInsertInput {
    scan_id: string;
    subject_id: string;
    predicate: string;
    /** Normalised value written to object_value and object_raw */
    object_value: string;
    /** Only set when predicate maps to a numeric measurement */
    object_number?: number | null;
    value_type?: 'string' | 'number' | 'boolean';
    confidence: number;
    domain_authority?: number;
    freshness?: number;
    source_url: string;
    extraction_method?: string;
    prompt_hash?: string | null;
    workspace_id?: string | null;
}

export interface ClaimRow extends ClaimInsertInput {
    id: string;
    created_at: string;
}

export interface ClusterResolutionRow {
    cluster_id: string;
    subject_id: string;
    predicate: string;
    resolutions: Array<{
        id: string;
        value: string;
        probability: number;
        support: number;
        status: 'VERIFIED' | 'DEGRADED' | 'CONTRADICTORY';
        created_at: string;
    }>;
    members: Array<{
        claim_id: string;
        object_value: string;
        confidence: number;
    }>;
}

export interface ConflictingClaimRow {
    id: string;
    scan_id: string;
    subject_id: string;
    predicate: string;
    object_value: string;
    confidence: number;
    source_url: string;
    created_at: string;
}

// ---------------------------------------------------------------------------
// 1. createScan
// ---------------------------------------------------------------------------

export interface CreateScanInput {
    url: string;
    auditId?: string | null;
    workspaceId?: string | null;
    executionClass?: ScanRow['execution_class'];
    modelCount?: number;
    tripleCheck?: boolean;
}

/**
 * Inserts a new scan record in 'running' state.
 * Returns the assigned UUID.
 *
 * Call updateScanStatus() when the pipeline finishes or fails.
 */
export async function createScan(input: CreateScanInput): Promise<ScanRow> {
    if (!isDatabaseAvailable()) {
        throw new Error('knowledgeGraphRepository.createScan: database unavailable');
    }

    const pool = getPool();
    const { rows } = await pool.query<ScanRow>(
        `INSERT INTO scans
           (audit_id, workspace_id, url, status, execution_class, model_count, triple_check)
         VALUES ($1, $2, $3, 'running', $4, $5, $6)
         RETURNING *`,
        [
            input.auditId ?? null,
            input.workspaceId ?? null,
            input.url,
            input.executionClass ?? 'observer',
            input.modelCount ?? 0,
            input.tripleCheck ?? false,
        ],
    );
    return rows[0];
}

/**
 * Transitions a scan to 'complete' or 'failed'.
 * Should always be called once the pipeline resolves or rejects.
 */
export async function updateScanStatus(
    scanId: string,
    status: 'complete' | 'failed',
): Promise<void> {
    if (!isDatabaseAvailable()) return;
    const pool = getPool();
    await pool.query(`UPDATE scans SET status = $1 WHERE id = $2`, [status, scanId]);
}

// ---------------------------------------------------------------------------
// 2. createClaim
// ---------------------------------------------------------------------------

/**
 * Inserts a single claim row and returns it with its assigned UUID.
 *
 * Prefer batch insertions via graphIngestionService for high-volume pipelines.
 * This function is for targeted single-claim writes (fix plans, manual corrections).
 */
export async function createClaim(input: ClaimInsertInput): Promise<ClaimRow> {
    if (!isDatabaseAvailable()) {
        throw new Error('knowledgeGraphRepository.createClaim: database unavailable');
    }

    const pool = getPool();
    const { rows } = await pool.query<ClaimRow>(
        `INSERT INTO claims
           (scan_id, workspace_id, subject_id, predicate,
            object_value, object_raw, object_number,
            value_type, confidence, domain_authority, freshness,
            source_url, extraction_method, prompt_hash)
         VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING *`,
        [
            input.scan_id,
            input.workspace_id ?? null,
            input.subject_id,
            input.predicate,
            input.object_value,
            input.object_number ?? null,
            input.value_type ?? 'string',
            input.confidence,
            input.domain_authority ?? null,
            input.freshness ?? null,
            input.source_url,
            input.extraction_method ?? 'manual',
            input.prompt_hash ?? null,
        ],
    );
    return rows[0];
}

// ---------------------------------------------------------------------------
// 3. linkClaimToCluster
// ---------------------------------------------------------------------------

/**
 * Ensures a claim_cluster row exists for (subject_id, predicate) and
 * inserts a cluster_member row linking the given claim to it.
 *
 * Uses the `upsert_claim_cluster` stored procedure where available;
 * falls back to a SELECT → INSERT if the procedure does not exist.
 * All DB work runs inside a single PoolClient transaction to prevent
 * concurrent-insert races on the cluster row.
 *
 * Returns the cluster UUID.
 */
export async function linkClaimToCluster(
    subjectId: string,
    predicate: string,
    claimId: string,
): Promise<string> {
    if (!isDatabaseAvailable()) {
        throw new Error('knowledgeGraphRepository.linkClaimToCluster: database unavailable');
    }

    const pool = getPool();
    const client: PoolClient = await pool.connect();

    try {
        await client.query('BEGIN');

        // Prefer the stored procedure , a single round-trip, race-safe upsert.
        let clusterId: string;
        try {
            const { rows } = await client.query<{ id: string }>(
                `SELECT upsert_claim_cluster($1, $2) AS id`,
                [subjectId, predicate],
            );
            clusterId = rows[0].id;
        } catch (err: unknown) {
            // Procedure absent , fall back to explicit upsert
            const code = (err as { code?: string }).code;
            if (code !== '42883' /* undefined_function */ && code !== '42P01') throw err;

            await client.query(
                `INSERT INTO claim_clusters (subject_id, predicate)
                 VALUES ($1, $2)
                 ON CONFLICT (subject_id, predicate) DO NOTHING`,
                [subjectId, predicate],
            );
            const { rows } = await client.query<{ id: string }>(
                `SELECT id FROM claim_clusters WHERE subject_id = $1 AND predicate = $2`,
                [subjectId, predicate],
            );
            clusterId = rows[0].id;
        }

        // Insert cluster member , silently ignore duplicates
        await client.query(
            `INSERT INTO cluster_members (cluster_id, claim_id)
             VALUES ($1, $2)
             ON CONFLICT DO NOTHING`,
            [clusterId, claimId],
        );

        await client.query('COMMIT');
        return clusterId;
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}

// ---------------------------------------------------------------------------
// 4. getSubjectResolution
// ---------------------------------------------------------------------------

/**
 * Returns the full resolution state for a subject + predicate pair:
 * cluster metadata, all resolution candidates ordered by probability,
 * and the contributing claim values.
 *
 * Returns null when no cluster exists for the given key.
 */
export async function getSubjectResolution(
    subjectId: string,
    predicate: string,
): Promise<ClusterResolutionRow | null> {
    if (!isDatabaseAvailable()) return null;

    const pool = getPool();

    // Cluster + resolutions
    const clusterQ = await pool.query<{
        id: string;
        subject_id: string;
        predicate: string;
    }>(
        `SELECT id, subject_id, predicate
         FROM claim_clusters
         WHERE subject_id = $1 AND predicate = $2
         LIMIT 1`,
        [subjectId, predicate],
    );
    if (clusterQ.rows.length === 0) return null;

    const cluster = clusterQ.rows[0];

    const [resolutionQ, membersQ] = await Promise.all([
        pool.query<{
            id: string;
            value: string;
            probability: number;
            support: number;
            status: ClusterResolutionRow['resolutions'][number]['status'];
            created_at: string;
        }>(
            `SELECT id, value, probability, support, status, created_at
             FROM resolutions
             WHERE cluster_id = $1
             ORDER BY probability DESC`,
            [cluster.id],
        ),
        pool.query<{ claim_id: string; object_value: string; confidence: number }>(
            `SELECT cm.claim_id, c.object_value, c.confidence
             FROM cluster_members cm
             JOIN claims c ON c.id = cm.claim_id
             WHERE cm.cluster_id = $1`,
            [cluster.id],
        ),
    ]);

    return {
        cluster_id: cluster.id,
        subject_id: cluster.subject_id,
        predicate: cluster.predicate,
        resolutions: resolutionQ.rows,
        members: membersQ.rows,
    };
}

// ---------------------------------------------------------------------------
// 5. getConflictsForScan
// ---------------------------------------------------------------------------

/** Confidence below which a claim is treated as a conflict indicator. */
const CONFLICT_CONFIDENCE_FLOOR = 0.5;

/**
 * Returns claims from the given scan that fall below the confidence floor,
 * indicating unresolved or contradicted evidence.
 *
 * Results are ordered by confidence ascending so the weakest signals appear
 * first , callers can truncate at a reasonable count for display or triage.
 */
export async function getConflictsForScan(scanId: string): Promise<ConflictingClaimRow[]> {
    if (!isDatabaseAvailable()) return [];

    const pool = getPool();
    const { rows } = await pool.query<ConflictingClaimRow>(
        `SELECT id, scan_id, subject_id, predicate,
                object_value, confidence, source_url, created_at
         FROM claims
         WHERE scan_id = $1
           AND confidence < $2
         ORDER BY confidence ASC`,
        [scanId, CONFLICT_CONFIDENCE_FLOOR],
    );
    return rows;
}

