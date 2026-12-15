/**
 * Audit Fixture for P0 Integration Tests
 * 
 * Creates test audit records with visibility scores.
 * Used to test snapshot immutability and expiry enforcement.
 */

import { getPool } from '../../services/postgresql.js';

export interface AuditTestFixture {
    id: string;
    workspaceId: string;
    userId: string;
    targetUrl: string;
    visibilityScore: number;
    createdAt: Date;
}

/**
 * Create a test audit record
 */
export async function createTestAudit(
    workspaceId: string,
    userId: string,
    targetUrl: string = 'https://test-entity.local',
    visibilityScore: number = 75,
    tier: string = 'observer'
): Promise<AuditTestFixture> {
    const pool = getPool();

    const { rows } = await pool.query(
        `INSERT INTO audits 
     (workspace_id, user_id, url, visibility_score, tier_at_analysis, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
     RETURNING id, workspace_id, user_id, url AS target_url, visibility_score, created_at`,
        [workspaceId, userId, targetUrl, visibilityScore, tier]
    );

    if (rows.length === 0) {
        throw new Error(`[fixture] Failed to create audit for workspace ${workspaceId}`);
    }

    return {
        id: rows[0].id,
        workspaceId: rows[0].workspace_id,
        userId: rows[0].user_id,
        targetUrl: rows[0].target_url,
        visibilityScore: rows[0].visibility_score,
        createdAt: rows[0].created_at,
    };
}

/**
 * Update an audit's visibility score
 */
export async function updateAuditScore(auditId: string, newScore: number): Promise<number> {
    const pool = getPool();

    const { rows } = await pool.query(
        `UPDATE audits 
     SET visibility_score = $1, updated_at = NOW()
     WHERE id = $2
     RETURNING visibility_score`,
        [newScore, auditId]
    );

    if (rows.length === 0) {
        throw new Error(`[fixture] Failed to update audit ${auditId}`);
    }

    return rows[0].visibility_score;
}

/**
 * Get an audit by ID
 */
export async function getAudit(auditId: string): Promise<AuditTestFixture | null> {
    const pool = getPool();

    const { rows } = await pool.query(
        `SELECT id, workspace_id, user_id, url AS target_url, visibility_score, created_at
     FROM audits
     WHERE id = $1`,
        [auditId]
    );

    if (rows.length === 0) {
        return null;
    }

    return {
        id: rows[0].id,
        workspaceId: rows[0].workspace_id,
        userId: rows[0].user_id,
        targetUrl: rows[0].target_url,
        visibilityScore: rows[0].visibility_score,
        createdAt: rows[0].created_at,
    };
}

/**
 * Delete an audit (cleanup)
 */
export async function deleteAudit(auditId: string): Promise<void> {
    const pool = getPool();

    // Delete public links first (foreign key constraint)
    await pool.query(`DELETE FROM public_report_links WHERE audit_id = $1`, [auditId]);

    // Then delete audit
    await pool.query(`DELETE FROM audits WHERE id = $1`, [auditId]);
}
