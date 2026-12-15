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

    it('workspace_members links users to workspaces (tenancy model)', async () => {
        // Users are not owned by one workspace; membership lives in workspace_members.
        const { rows } = await pool.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
      AND table_name = 'workspace_members'
      AND column_name IN ('workspace_id', 'user_id', 'role')
    `);

        expect(rows.map(r => r.column_name).sort()).toEqual(['role', 'user_id', 'workspace_id']);
    });

    it('foreign key constraints enforce cascade deletes', async () => {
        const { rows } = await pool.query(`
      SELECT conrelid::regclass::text AS child, confrelid::regclass::text AS parent, confdeltype
      FROM pg_constraint
      WHERE contype = 'f'
      AND (
        (conrelid = 'public.public_report_links'::regclass AND confrelid = 'public.audits'::regclass)
        OR (conrelid = 'public.audits'::regclass AND confrelid = 'public.workspaces'::regclass)
      )
    `);

        const rule = (child: string, parent: string) =>
            rows.find(r => r.child === child && r.parent === parent)?.confdeltype;

        // 'c' = ON DELETE CASCADE
        expect(rule('public_report_links', 'audits')).toBe('c');
        expect(rule('audits', 'workspaces')).toBe('c');
    });

    async function createOrgWorkspaceUser() {
        const userId = crypto.randomUUID();
        const orgId = crypto.randomUUID();
        const workspaceId = crypto.randomUUID();
        const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        await pool.query(
            `INSERT INTO users (id, email, password_hash, tier, is_verified) VALUES ($1, $2, 'fixture-not-a-real-hash', 'observer', true)`,
            [userId, `verify-p0-${stamp}@test.local`]
        );
        await pool.query(
            `INSERT INTO organizations (id, name, slug, owner_user_id) VALUES ($1, $2, $3, $4)`,
            [orgId, `verify-p0-org-${stamp}`, `verify-p0-org-${stamp}`, userId]
        );
        await pool.query(
            `INSERT INTO workspaces (id, organization_id, name, slug, created_by_user_id) VALUES ($1, $2, $3, $4, $5)`,
            [workspaceId, orgId, `verify-p0-ws-${stamp}`, `verify-p0-ws-${stamp}`, userId]
        );
        return { userId, orgId, workspaceId };
    }

    async function dropOrgWorkspaceUser(ids: { userId: string; orgId: string; workspaceId: string }) {
        await pool.query(`DELETE FROM workspaces WHERE id = $1`, [ids.workspaceId]);
        await pool.query(`DELETE FROM organizations WHERE id = $1`, [ids.orgId]);
        await pool.query(`DELETE FROM users WHERE id = $1`, [ids.userId]);
    }

    it('test user can create and delete test data', async () => {
        const ids = await createOrgWorkspaceUser();

        const { rows } = await pool.query(`SELECT id FROM workspaces WHERE id = $1`, [ids.workspaceId]);
        expect(rows.length).toBe(1);

        await dropOrgWorkspaceUser(ids);

        const { rows: afterDelete } = await pool.query(`SELECT id FROM workspaces WHERE id = $1`, [ids.workspaceId]);
        expect(afterDelete.length).toBe(0);
    });

    it('snapshot_json column can store and retrieve JSONB data', async () => {
        const testSnapshot = {
            entityName: 'test-entity',
            score: 85,
            publishedAt: new Date().toISOString(),
        };

        const ids = await createOrgWorkspaceUser();
        const testAuditId = crypto.randomUUID();
        try {
            await pool.query(
                `INSERT INTO audits (id, user_id, workspace_id, url) VALUES ($1, $2, $3, $4)`,
                [testAuditId, ids.userId, ids.workspaceId, 'https://test.local']
            );

            await pool.query(
                `INSERT INTO public_report_links (audit_id, user_id, workspace_id, slug, public_token, is_active, snapshot_json)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                [testAuditId, ids.userId, ids.workspaceId, `test-slug-${Date.now()}`, `token-${Date.now()}`, true, JSON.stringify(testSnapshot)]
            );

            const { rows } = await pool.query(
                `SELECT snapshot_json FROM public_report_links WHERE audit_id = $1`,
                [testAuditId]
            );

            expect(rows.length).toBe(1);
            expect(rows[0].snapshot_json).toEqual(testSnapshot);
        } finally {
            // audits -> public_report_links cascade; workspace delete cascades audits.
            await pool.query(`DELETE FROM audits WHERE id = $1`, [testAuditId]);
            await dropOrgWorkspaceUser(ids);
        }
    });
});
