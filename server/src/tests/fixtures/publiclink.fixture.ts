/**
 * Public Link Fixture for P0 Integration Tests
 * 
 * Creates test public report links with snapshots.
 * Used to test snapshot immutability, expiry, and revocation.
 */

import { getPool } from '../../services/postgresql.js';
import { createOrRefreshPublicReportLink } from '../../services/publicReportLinks.js';

export interface PublicLinkTestFixture {
    id: string;
    auditId: string;
    token: string;
    slug: string;
    isActive: boolean;
    expiresAt: Date | null;
    snapshotJson: any;
}

/**
 * Create a test public link with snapshot
 */
export async function createTestPublicLink(
    auditId: string,
    workspaceId: string,
    userId: string,
    auditData: {
        entityName: string;
        score: number;
        citationRate: number;
        topGap?: string;
        topModel?: string;
        publishedAt?: Date;
    }
): Promise<PublicLinkTestFixture> {
    // Use the real service to create the link
    const result = await createOrRefreshPublicReportLink({
        auditId,
        workspaceId,
        userId,
        targetUrl: 'https://test-entity.local',
        auditData,
    });

    // Fetch the created link to get full details
    const pool = getPool();
    const { rows } = await pool.query(
        `SELECT id, audit_id, public_token, slug, is_active, expires_at, snapshot_json
     FROM public_report_links
     WHERE audit_id = $1`,
        [auditId]
    );

    if (rows.length === 0) {
        throw new Error(`[fixture] Failed to create public link for audit ${auditId}`);
    }

    return {
        id: rows[0].id,
        auditId: rows[0].audit_id,
        token: rows[0].public_token,
        slug: rows[0].slug,
        isActive: rows[0].is_active,
        expiresAt: rows[0].expires_at,
        snapshotJson: rows[0].snapshot_json,
    };
}

/**
 * Set expiry on a public link (for testing expiration)
 */
export async function setLinkExpiry(linkId: string, expiresAt: Date): Promise<void> {
    const pool = getPool();

    await pool.query(
        `UPDATE public_report_links
     SET expires_at = $1, updated_at = NOW()
     WHERE id = $2`,
        [expiresAt, linkId]
    );
}

/**
 * Set link to expired (yesterday)
 */
export async function expireLink(linkId: string): Promise<void> {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    await setLinkExpiry(linkId, yesterday);
}

/**
 * Revoke a public link
 */
export async function revokeLink(linkId: string): Promise<void> {
    const pool = getPool();

    await pool.query(
        `UPDATE public_report_links
     SET is_active = false, updated_at = NOW()
     WHERE id = $1`,
        [linkId]
    );
}

/**
 * Get a public link by ID
 */
export async function getPublicLink(linkId: string): Promise<PublicLinkTestFixture | null> {
    const pool = getPool();

    const { rows } = await pool.query(
        `SELECT id, audit_id, public_token, slug, is_active, expires_at, snapshot_json
     FROM public_report_links
     WHERE id = $1`,
        [linkId]
    );

    if (rows.length === 0) {
        return null;
    }

    return {
        id: rows[0].id,
        auditId: rows[0].audit_id,
        token: rows[0].public_token,
        slug: rows[0].slug,
        isActive: rows[0].is_active,
        expiresAt: rows[0].expires_at,
        snapshotJson: rows[0].snapshot_json,
    };
}

/**
 * Delete a public link (cleanup)
 */
export async function deletePublicLink(linkId: string): Promise<void> {
    const pool = getPool();

    await pool.query(`DELETE FROM public_report_links WHERE id = $1`, [linkId]);
}
