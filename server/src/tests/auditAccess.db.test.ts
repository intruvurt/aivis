import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';

import { getPool, runMigrations } from '../services/postgresql.js';
import { loadAccessibleAudit, userCanAccessAudit } from '../services/auditAccess.js';

const HAS_DB = Boolean(String(process.env.DATABASE_URL || '').trim());
const describeIfDb = HAS_DB ? describe : describe.skip;
let dbReady = false;

async function withRollback<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await getPool().connect();
    try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('ROLLBACK');
        return result;
    } finally {
        client.release();
    }
}

describeIfDb('database-backed audit ownership', () => {
    beforeAll(async () => {
        try {
            await runMigrations();
            const client = await getPool().connect();
            client.release();
            dbReady = true;
        } catch (error) {
            dbReady = false;
            console.warn('[auditAccess.db] skipping: database not reachable', error);
        }
    }, 120_000);

    it('returns the audit only to the owner or a workspace member in the same tenant', async () => {
        if (!dbReady) return;

        await withRollback(async (client) => {
            const ownerId = randomUUID();
            const teammateId = randomUUID();
            const outsiderId = randomUUID();
            const orgId = randomUUID();
            const workspaceId = randomUUID();
            const auditId = randomUUID();

            await client.query(
                `INSERT INTO users (id, email, password_hash, tier, is_verified)
         VALUES ($1, $2, 'hash', 'agency', TRUE),
                ($3, $4, 'hash', 'agency', TRUE),
                ($5, $6, 'hash', 'agency', TRUE)`,
                [
                    ownerId, `owner-${ownerId}@example.com`,
                    teammateId, `teammate-${teammateId}@example.com`,
                    outsiderId, `outsider-${outsiderId}@example.com`,
                ],
            );

            await client.query(
                `INSERT INTO organizations (id, name, slug, owner_user_id, is_personal)
         VALUES ($1, 'Tenant A Org', $2, $3, FALSE)`,
                [orgId, `tenant-a-${orgId.slice(0, 8)}`, ownerId],
            );

            await client.query(
                `INSERT INTO workspaces (id, organization_id, name, slug, created_by_user_id, is_default)
         VALUES ($1, $2, 'Tenant A Workspace', 'tenant-a', $3, FALSE)`,
                [workspaceId, orgId, ownerId],
            );

            await client.query(
                `INSERT INTO workspace_members (workspace_id, user_id, role)
         VALUES ($1, $2, 'owner'),
                ($1, $3, 'member')`,
                [workspaceId, ownerId, teammateId],
            );

            await client.query(
                `INSERT INTO audits (id, user_id, workspace_id, url, normalized_url, visibility_score, result, status)
         VALUES ($1, $2, $3, 'https://tenant-a.example', 'https://tenant-a.example/', 72, '{"summary":"private"}'::jsonb, 'completed')`,
                [auditId, ownerId, workspaceId],
            );

            const ownerView = await loadAccessibleAudit(auditId, ownerId, client);
            const teammateView = await loadAccessibleAudit(auditId, teammateId, client);
            const outsiderView = await loadAccessibleAudit(auditId, outsiderId, client);

            expect(ownerView?.id).toBe(auditId);
            expect(teammateView?.id).toBe(auditId);
            expect(outsiderView).toBeNull();
            expect(await userCanAccessAudit(auditId, outsiderId, client)).toBe(false);
        });
    });

    it('does not leak timestamps, score previews, or audit metadata to another tenant through the ownership loader', async () => {
        if (!dbReady) return;

        await withRollback(async (client) => {
            const ownerId = randomUUID();
            const outsiderId = randomUUID();
            const orgId = randomUUID();
            const workspaceId = randomUUID();
            const auditId = randomUUID();

            await client.query(
                `INSERT INTO users (id, email, password_hash, tier, is_verified)
         VALUES ($1, $2, 'hash', 'signal', TRUE),
                ($3, $4, 'hash', 'signal', TRUE)`,
                [ownerId, `owner-${ownerId}@example.com`, outsiderId, `outsider-${outsiderId}@example.com`],
            );

            await client.query(
                `INSERT INTO organizations (id, name, slug, owner_user_id, is_personal)
         VALUES ($1, 'Tenant B Org', $2, $3, FALSE)`,
                [orgId, `tenant-b-${orgId.slice(0, 8)}`, ownerId],
            );

            await client.query(
                `INSERT INTO workspaces (id, organization_id, name, slug, created_by_user_id, is_default)
         VALUES ($1, $2, 'Tenant B Workspace', 'tenant-b', $3, FALSE)`,
                [workspaceId, orgId, ownerId],
            );

            await client.query(
                `INSERT INTO workspace_members (workspace_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
                [workspaceId, ownerId],
            );

            await client.query(
                `INSERT INTO audits (id, user_id, workspace_id, url, normalized_url, visibility_score, result, status)
         VALUES ($1, $2, $3, 'https://hidden.example', 'https://hidden.example/', 91, '{"private":"signal"}'::jsonb, 'completed')`,
                [auditId, ownerId, workspaceId],
            );

            const outsiderView = await loadAccessibleAudit(auditId, outsiderId, client);

            expect(outsiderView).toBeNull();
        });
    });
});