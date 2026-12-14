/**
 * BRAG Evidence Store
 *
 * Persists BRAG gate results and snapshots to the database.
 * Reuses existing tables (audit_score_snapshots, cite_ledger, brag_trail)
 * rather than creating duplicates.
 */

import { getPool } from '../postgresql.js';
import type { BragSnapshot } from './bragTypes.js';

/**
 * Load the most recent prior snapshot for an entity/URL.
 * Reuses audit_score_snapshots.
 */
export async function loadPriorSnapshot(
    url: string,
    currentAuditId: string,
): Promise<BragSnapshot | null> {
    try {
        const res = await getPool().query(
            `SELECT audit_id, url, visibility_score, content_hash, created_at
         FROM audit_score_snapshots
        WHERE normalized_url = $1 AND audit_id <> $2
        ORDER BY created_at DESC
        LIMIT 1`,
            [url, currentAuditId],
        );
        if (!res.rows.length) return null;

        const row = res.rows[0];
        return {
            id: row.audit_id,
            entityId: row.url,
            scanId: row.audit_id,
            contentHash: row.content_hash ?? '',
            evidenceHash: '',
            score: Number(row.visibility_score ?? 0),
            createdAt: row.created_at?.toISOString?.() ?? new Date().toISOString(),
            findingsJson: '',
        };
    } catch (err: any) {
        console.warn(`[brag] loadPriorSnapshot failed: ${err?.message ?? err}`);
        return null;
    }
}

/**
 * Persist a snapshot for the AUDITABLE gate.
 * Reuses audit_score_snapshots (upsert by audit_id).
 * Requires a real user_id (NOT NULL column).
 */
export async function persistSnapshot(
    snapshot: BragSnapshot,
    userId: string,
    workspaceId?: string | null,
    url?: string,
): Promise<void> {
    try {
        // The audit's own snapshot row (if any) keeps its score; BRAG only adds
        // the content hash used by the AUDITABLE gate on the next run.
        await getPool().query(
            `INSERT INTO audit_score_snapshots (audit_id, user_id, workspace_id, url, normalized_url, visibility_score, content_hash, created_at)
       VALUES ($1, $2, $3, $4, $4, $5, $6, $7)
       ON CONFLICT (audit_id) DO UPDATE
         SET content_hash = EXCLUDED.content_hash`,
            [
                snapshot.id,
                userId,
                workspaceId ?? null,
                url || snapshot.scanId,
                snapshot.score,
                snapshot.contentHash,
                snapshot.createdAt,
            ],
        );
    } catch (err: any) {
        console.warn(`[brag] persistSnapshot failed: ${err?.message ?? err}`);
    }
}

/**
 * Persist BRAG gate results to brag_trail.
 * Each finding becomes a trail row linked to the audit run.
 */
export async function persistBragTrail(
    auditRunId: string,
    findings: Array<{ brag_id: string; title: string; severity: string; confidence: number; remediation?: string }>,
): Promise<void> {
    if (!findings.length) return;
    try {
        for (const f of findings) {
            await getPool().query(
                `INSERT INTO brag_trail (audit_run_id, recommendation_id, build_source, reference_ids, confidence, ground_output)
         VALUES ($1, $2, $3, $4, $5, $6)`,
                [
                    auditRunId,
                    f.brag_id,
                    'brag_framework_v1',
                    JSON.stringify([f.title]),
                    f.confidence,
                    JSON.stringify({ severity: f.severity, remediation: f.remediation ?? null }),
                ],
            );
        }
    } catch (err: any) {
        console.warn(`[brag] persistBragTrail failed: ${err?.message ?? err}`);
    }
}