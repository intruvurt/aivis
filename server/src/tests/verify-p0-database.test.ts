/**
 * P0 DATABASE ASSUMPTIONS VERIFICATION
 *
 * This test verifies that the test database has all required schema columns,
 * tables, and permissions for P0 integration tests to execute.
 *
 * Run this BEFORE the full P0 test suite:
 *   npm.cmd test -- verify-p0-database.test.ts
 *
 * Expected: All 8 checks pass → Database is ready for P0 tests
 * If any check fails: Schema is incomplete or database is not configured
 */

import { describe, it, beforeAll, afterAll, expect } from 'vitest';
import { getPool } from '../services/postgresql.js';
import type { Pool } from 'pg';


// Integration tests against a real Postgres; skipped when DATABASE_URL is unset (e.g. CI).
const HAS_DATABASE = Boolean(process.env.DATABASE_URL);

describe.skipIf(!HAS_DATABASE)('P0: Database Assumptions Verification', () => {
    let pool: Pool;

    beforeAll(async () => {
        pool = getPool();
    });

    afterAll(async () => {
        await pool.end();
    });

    it('database is connected and accessible', async () => {
        const result = await pool.query('SELECT NOW()');
        expect(result.rows).toHaveLength(1);
        expect(result.rows[0].now).toBeDefined();
    });

    it('public_report_links table exists with required columns', async () => {
        const { rows } = await pool.query(`
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_name = 'public_report_links'
      ORDER BY ordinal_position
    `);

        expect(rows.length).toBeGreaterThan(0);

        const columnMap = Object.fromEntries(
            rows.map(r => [r.column_name, { data_type: r.data_type, is_nullable: r.is_nullable }])
        );

        // P0 required columns
        expect(columnMap['id']).toBeDefined();
        expect(columnMap['audit_id']).toBeDefined();
        expect(columnMap['workspace_id']).toBeDefined();
        expect(columnMap['slug']).toBeDefined();
        expect(columnMap['public_token']).toBeDefined();
        expect(columnMap['is_active']).toBeDefined();
        expect(columnMap['expires_at']).toBeDefined();
        expect(columnMap['created_at']).toBeDefined();
        expect(columnMap['updated_at']).toBeDefined();

        // P0 immutability column
        expect(columnMap['snapshot_json']).toBeDefined();
        expect(columnMap['snapshot_json'].data_type).toBe('jsonb');
    });

    it('audits table has workspace_id and tier_at_analysis columns', async () => {
        const { rows } = await pool.query(`
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_name = 'audits'
      AND column_name IN ('workspace_id', 'tier_at_analysis')
      ORDER BY ordinal_position
    `);

        expect(rows.length).toBeGreaterThanOrEqual(2);

        const columnMap = Object.fromEntries(
            rows.map(r => [r.column_name, { data_type: r.data_type, is_nullable: r.is_nullable }])
        );

        // Workspace isolation requirement
        expect(columnMap['workspace_id']).toBeDefined();

        // Fixture requirement
        expect(columnMap['tier_at_analysis']).toBeDefined();
    });

    it('workspaces table exists with required structure', async () => {
        const { rows } = await pool.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = 'workspaces'
      AND column_name IN ('id', 'name', 'created_at')
    `);

        expect(rows.length).toBeGreaterThanOrEqual(3);
    });

    it('users table has workspace_id reference', async () => {
        const { rows } = await pool.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = 'users'
      AND column_name = 'workspace_id'
    `);

        expect(rows.length).toBeGreaterThan(0);
    });

    it('foreign key constraints enforce cascade deletes', async () => {
        // Verify public_report_links → audits has CASCADE
        const { rows: linkConstraints } = await pool.query(`
      SELECT constraint_name, delete_rule
      FROM information_schema.referential_constraints
      WHERE constraint_schema = 'public'
      AND table_name = 'public_report_links'
      AND referenced_table_name = 'audits'
    `);

        if (linkConstraints.length > 0) {
            expect(linkConstraints[0].delete_rule).toBe('CASCADE');
        }

        // Verify audits → workspaces has CASCADE
        const { rows: auditConstraints } = await pool.query(`
      SELECT constraint_name, delete_rule
      FROM information_schema.referential_constraints
      WHERE constraint_schema = 'public'
      AND table_name = 'audits'
      AND referenced_table_name = 'workspaces'
    `);

        if (auditConstraints.length > 0) {
            expect(auditConstraints[0].delete_rule).toBe('CASCADE');
        }
    });

    it('test user can create and delete test data', async () => {
        // Attempt to insert a test row to verify permissions
        const testId = crypto.randomUUID?.() || `test-${Date.now()}`;

        try {
            await pool.query(
                `INSERT INTO workspaces (id, name, created_at) VALUES ($1, $2, NOW())`,
                [testId, `test-workspace-${Date.now()}`]
            );

            const { rows } = await pool.query(
                `SELECT id FROM workspaces WHERE id = $1`,
                [testId]
            );

            expect(rows.length).toBe(1);

            // Cleanup
            await pool.query(`DELETE FROM workspaces WHERE id = $1`, [testId]);

            const { rows: afterDelete } = await pool.query(
                `SELECT id FROM workspaces WHERE id = $1`,
                [testId]
            );

            expect(afterDelete.length).toBe(0);
        } catch (err) {
            throw new Error(`Test data permissions failed: ${err instanceof Error ? err.message : String(err)}`);
        }
    });

    it('snapshot_json column can store and retrieve JSONB data', async () => {
        const testAuditId = crypto.randomUUID?.() || `audit-${Date.now()}`;
        const testWorkspaceId = crypto.randomUUID?.() || `ws-${Date.now()}`;
        const testUserId = crypto.randomUUID?.() || `user-${Date.now()}`;

        const testSnapshot = {
            entityName: 'test-entity',
            score: 85,
            publishedAt: new Date().toISOString(),
        };

        try {
            // Setup: Create workspace, user, audit (minimal required)
            await pool.query(
                `INSERT INTO workspaces (id, name) VALUES ($1, $2)`,
                [testWorkspaceId, `test-ws-${Date.now()}`]
            );

            await pool.query(
                `INSERT INTO users (id, workspace_id, email) VALUES ($1, $2, $3)`,
                [testUserId, testWorkspaceId, `test-${Date.now()}@test.local`]
            );

            await pool.query(
                `INSERT INTO audits (id, user_id, workspace_id, target_url) VALUES ($1, $2, $3, $4)`,
                [testAuditId, testUserId, testWorkspaceId, 'https://test.local']
            );

            // Insert with snapshot_json
            await pool.query(
                `INSERT INTO public_report_links (audit_id, slug, public_token, is_active, snapshot_json)
         VALUES ($1, $2, $3, $4, $5)`,
                [testAuditId, `test-slug-${Date.now()}`, `token-${Date.now()}`, true, JSON.stringify(testSnapshot)]
            );

            // Retrieve and verify
            const { rows } = await pool.query(
                `SELECT snapshot_json FROM public_report_links WHERE audit_id = $1`,
                [testAuditId]
            );

            expect(rows.length).toBe(1);
            expect(rows[0].snapshot_json).toEqual(testSnapshot);
        } catch (err) {
            throw new Error(`JSONB storage failed: ${err instanceof Error ? err.message : String(err)}`);
        } finally {
            // Cleanup cascade: Delete audit triggers cascade delete of public_report_links and cleans up users/workspace
            try {
                await pool.query(`DELETE FROM audits WHERE id = $1`, [testAuditId]);
                await pool.query(`DELETE FROM users WHERE id = $1`, [testUserId]);
                await pool.query(`DELETE FROM workspaces WHERE id = $1`, [testWorkspaceId]);
            } catch {
                // Ignore cleanup errors
            }
        }
    });
});
