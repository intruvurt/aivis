import express from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';

import { getPool, runMigrations } from '../services/postgresql.js';
import { AUDIT_ACCESS_SQL, loadAccessibleAudit } from '../services/auditAccess.js';

const authState = vi.hoisted(() => ({
    userId: '',
    tier: 'signal',
}));

vi.mock('../middleware/authRequired.js', () => ({
    authRequired: (req: any, _res: any, next: any) => {
        req.user = {
            id: authState.userId,
            tier: authState.tier,
            email: `${authState.userId}@example.com`,
        };
        next();
    },
}));

vi.mock('../middleware/auth.js', () => ({
    protect: (req: any, _res: any, next: any) => {
        req.user = {
            id: authState.userId,
            tier: authState.tier,
            email: `${authState.userId}@example.com`,
        };
        next();
    },
}));

vi.mock('../middleware/usageEnforcement.js', () => ({
    default: () => (_req: any, _res: any, next: any) => next(),
}));

const HAS_DB = Boolean(String(process.env.DATABASE_URL || '').trim());
const describeIfDb = HAS_DB ? describe : describe.skip;
let dbReady = false;

type Fixture = {
    auditId: string;
    ownerUserId: string;
    outsiderUserId: string;
    scanRunId: string;
    hiddenUrl: string;
};

async function seedFixture(): Promise<Fixture> {
    const pool = getPool();

    const ownerUserId = randomUUID();
    const outsiderUserId = randomUUID();
    const ownerOrgId = randomUUID();
    const outsiderOrgId = randomUUID();
    const ownerWorkspaceId = randomUUID();
    const outsiderWorkspaceId = randomUUID();
    const auditId = randomUUID();
    const scanRunId = randomUUID();
    const hiddenUrl = `https://tenant-a-${auditId.slice(0, 8)}.example`;

    await pool.query(
        `INSERT INTO users (id, email, password_hash, tier, is_verified)
         VALUES ($1, $2, 'hash', 'signal', TRUE),
                ($3, $4, 'hash', 'signal', TRUE)`,
        [
            ownerUserId,
            `owner-${ownerUserId}@example.com`,
            outsiderUserId,
            `outsider-${outsiderUserId}@example.com`,
        ],
    );

    await pool.query(
        `INSERT INTO organizations (id, name, slug, owner_user_id, is_personal)
         VALUES ($1, 'Tenant A Org', $2, $3, FALSE),
                ($4, 'Tenant B Org', $5, $6, FALSE)`,
        [
            ownerOrgId,
            `tenant-a-${ownerOrgId.slice(0, 8)}`,
            ownerUserId,
            outsiderOrgId,
            `tenant-b-${outsiderOrgId.slice(0, 8)}`,
            outsiderUserId,
        ],
    );

    await pool.query(
        `INSERT INTO workspaces (id, organization_id, name, slug, created_by_user_id, is_default)
         VALUES ($1, $2, 'Tenant A Workspace', $3, $4, FALSE),
                ($5, $6, 'Tenant B Workspace', $7, $8, FALSE)`,
        [
            ownerWorkspaceId,
            ownerOrgId,
            `tenant-a-ws-${ownerWorkspaceId.slice(0, 6)}`,
            ownerUserId,
            outsiderWorkspaceId,
            outsiderOrgId,
            `tenant-b-ws-${outsiderWorkspaceId.slice(0, 6)}`,
            outsiderUserId,
        ],
    );

    await pool.query(
        `INSERT INTO workspace_members (workspace_id, user_id, role)
         VALUES ($1, $2, 'owner'),
                ($3, $4, 'owner')`,
        [ownerWorkspaceId, ownerUserId, outsiderWorkspaceId, outsiderUserId],
    );

    await pool.query(
        `INSERT INTO audits (id, user_id, workspace_id, url, normalized_url, visibility_score, result, status)
         VALUES ($1, $2, $3, $4, $5, 91, '{"private":"signal"}'::jsonb, 'completed')`,
        [auditId, ownerUserId, ownerWorkspaceId, hiddenUrl, `${hiddenUrl}/`],
    );

    await pool.query(
        `INSERT INTO scan_runs (id, audit_id, url, domain, input_brand, status)
         VALUES ($1, $2, $3, $4, 'Tenant A', 'completed')`,
        [scanRunId, auditId, hiddenUrl, `${auditId.slice(0, 8)}.example`],
    );

    await pool.query(
        `INSERT INTO scan_events (scan_id, event_type, payload)
         VALUES ($1, 'stage_end', '{"status":"ok","duration":1200}'::jsonb)`,
        [scanRunId],
    );

    return {
        auditId,
        ownerUserId,
        outsiderUserId,
        scanRunId,
        hiddenUrl,
    };
}

async function cleanupFixture(fixture: Fixture) {
    const pool = getPool();
    await pool.query(`DELETE FROM scan_events WHERE scan_id = $1`, [fixture.scanRunId]).catch(() => null);
    await pool.query(`DELETE FROM scan_runs WHERE id = $1`, [fixture.scanRunId]).catch(() => null);
    await pool.query(`DELETE FROM audits WHERE id = $1`, [fixture.auditId]).catch(() => null);
    await pool.query(
        `DELETE FROM workspace_members WHERE user_id = ANY($1::uuid[])`,
        [[fixture.ownerUserId, fixture.outsiderUserId]],
    ).catch(() => null);
    await pool.query(
        `DELETE FROM workspaces WHERE created_by_user_id = ANY($1::uuid[])`,
        [[fixture.ownerUserId, fixture.outsiderUserId]],
    ).catch(() => null);
    await pool.query(
        `DELETE FROM organizations WHERE owner_user_id = ANY($1::uuid[])`,
        [[fixture.ownerUserId, fixture.outsiderUserId]],
    ).catch(() => null);
    await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [[fixture.ownerUserId, fixture.outsiderUserId]]).catch(() => null);
}

async function createExportApp() {
    const { default: exportRoutes } = await import('../routes/exportRoutes.js');
    const app = express();
    app.use(express.json());
    app.use('/api/export', exportRoutes);
    return app;
}

async function createTraceApp() {
    const { default: traceRoutes } = await import('../routes/auditTraceRoutes.js');
    const app = express();
    app.use(express.json());
    app.use('/api', traceRoutes);
    return app;
}

async function createCiteLedgerApp() {
    const { default: citeLedgerRoutes } = await import('../routes/citeLedgerRoutes.js');
    const app = express();
    app.use(express.json());
    app.use('/api/cite-ledger', citeLedgerRoutes);
    return app;
}

describeIfDb('database adversarial tenant isolation', () => {
    beforeAll(async () => {
        try {
            await runMigrations();
            const client = await getPool().connect();
            client.release();
            dbReady = true;
        } catch (error) {
            dbReady = false;
            console.warn('[tenantIsolationAdversarial.db] skipping: database not reachable', error);
        }
    }, 120_000);

    it('denies tenant-B access to tenant-A audit/export/trace/cite-ledger with no side-channel leakage', async () => {
        if (!dbReady) return;

        const fixture = await seedFixture();
        try {
            // Direct service proof
            const outsiderAudit = await loadAccessibleAudit(fixture.auditId, fixture.outsiderUserId);
            expect(outsiderAudit).toBeNull();

            // Repository SQL proof
            const raw = await getPool().query(AUDIT_ACCESS_SQL, [fixture.auditId, fixture.outsiderUserId]);
            expect(raw.rows).toEqual([]);

            authState.userId = fixture.outsiderUserId;
            authState.tier = 'signal';

            const exportApp = await createExportApp();
            const traceApp = await createTraceApp();
            const citeApp = await createCiteLedgerApp();

            const exportRes = await request(exportApp).get(`/api/export/html/${fixture.auditId}`);
            expect(exportRes.status).toBe(404);
            expect(exportRes.text).toContain('Audit not found');
            expect(exportRes.text).not.toContain(fixture.hiddenUrl);
            expect(exportRes.text).not.toContain('91');
            expect(exportRes.text).not.toContain('private');

            const traceRes = await request(traceApp).get(`/api/audits/${fixture.auditId}/trace`);
            expect([403, 404]).toContain(traceRes.status);
            expect(traceRes.body.events).toBeUndefined();
            expect(String(traceRes.body.error || '')).not.toContain(fixture.hiddenUrl);
            expect(JSON.stringify(traceRes.body)).not.toContain('stage_end');

            const citeRes = await request(citeApp).get(`/api/cite-ledger/audit/${fixture.auditId}/projection`);
            expect(citeRes.status).toBe(404);
            expect(citeRes.body.error).toBe('Audit not found');
            expect(citeRes.body.projection).toBeUndefined();
            expect(JSON.stringify(citeRes.body)).not.toContain(fixture.hiddenUrl);
            expect(JSON.stringify(citeRes.body)).not.toContain('91');

            // Owner still has access (control)
            authState.userId = fixture.ownerUserId;
            const ownerAudit = await loadAccessibleAudit(fixture.auditId, fixture.ownerUserId);
            expect(ownerAudit?.id).toBe(fixture.auditId);
        } finally {
            await cleanupFixture(fixture);
        }
    });
});
