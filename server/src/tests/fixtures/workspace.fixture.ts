/**
 * Workspace Fixture for P0 Integration Tests
 *
 * Creates test users, organizations, workspaces and memberships in the
 * database, matching the real schema (users -> organizations ->
 * workspaces -> workspace_members). Includes cleanup helpers for test
 * isolation.
 *
 * Note: this fixture previously inserted `workspaces.org_id` and
 * `users.workspace_id` (columns that do not exist) and used non-UUID ids, so
 * every DB-gated P0 suite failed before reaching its assertions.
 */

import { getPool } from '../../services/postgresql.js';
import { WORKSPACE_A, USER_A, WORKSPACE_B, USER_B } from './auth.fixture.js';

export interface WorkspaceTestFixture {
    workspaceId: string;
    userId: string;
    workspaceName: string;
    userEmail: string;
}

async function createUser(userId: string, userEmail: string): Promise<void> {
    await getPool().query(
        `INSERT INTO users (id, email, password_hash, tier, is_verified)
         VALUES ($1, $2, 'fixture-not-a-real-hash', 'observer', TRUE)
         ON CONFLICT (id) DO NOTHING`,
        [userId, userEmail],
    );
}

async function createWorkspace(
    workspaceId: string,
    workspaceName: string,
    orgId: string,
    ownerUserId: string,
): Promise<void> {
    const pool = getPool();
    await pool.query(
        `INSERT INTO organizations (id, name, slug, owner_user_id)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING`,
        [orgId, `${workspaceName}-org`, `${workspaceName}-org-${orgId.slice(-4)}`, ownerUserId],
    );
    await pool.query(
        `INSERT INTO workspaces (id, organization_id, name, slug, created_by_user_id)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO NOTHING`,
        [workspaceId, orgId, workspaceName, `${workspaceName}-${workspaceId.slice(-4)}`, ownerUserId],
    );
    await pool.query(
        `INSERT INTO workspace_members (workspace_id, user_id, role)
         VALUES ($1, $2, 'owner')
         ON CONFLICT DO NOTHING`,
        [workspaceId, ownerUserId],
    );
}

/**
 * Create Workspace A with User A
 */
export async function setupWorkspaceA(): Promise<WorkspaceTestFixture> {
    await createUser(USER_A.id, USER_A.email);
    await createWorkspace(WORKSPACE_A.id, WORKSPACE_A.name, WORKSPACE_A.orgId, USER_A.id);
    return {
        workspaceId: WORKSPACE_A.id,
        userId: USER_A.id,
        workspaceName: WORKSPACE_A.name,
        userEmail: USER_A.email,
    };
}

/**
 * Create Workspace B with User B
 */
export async function setupWorkspaceB(): Promise<WorkspaceTestFixture> {
    await createUser(USER_B.id, USER_B.email);
    await createWorkspace(WORKSPACE_B.id, WORKSPACE_B.name, WORKSPACE_B.orgId, USER_B.id);
    return {
        workspaceId: WORKSPACE_B.id,
        userId: USER_B.id,
        workspaceName: WORKSPACE_B.name,
        userEmail: USER_B.email,
    };
}

/**
 * Create both test workspaces
 */
export async function setupTestWorkspaces(): Promise<{
    workspaceA: WorkspaceTestFixture;
    workspaceB: WorkspaceTestFixture;
}> {
    const workspaceA = await setupWorkspaceA();
    const workspaceB = await setupWorkspaceB();
    return { workspaceA, workspaceB };
}

const OWNER_BY_WORKSPACE: Record<string, string> = {
    [WORKSPACE_A.id]: USER_A.id,
    [WORKSPACE_B.id]: USER_B.id,
};

/**
 * Delete a workspace and all related data, in reverse dependency order.
 */
async function deleteWorkspace(workspaceId: string): Promise<void> {
    const pool = getPool();
    await pool.query(
        `DELETE FROM public_report_links WHERE audit_id IN (SELECT id FROM audits WHERE workspace_id = $1)`,
        [workspaceId],
    );
    await pool.query(`DELETE FROM audits WHERE workspace_id = $1`, [workspaceId]);
    await pool.query(`DELETE FROM workspace_members WHERE workspace_id = $1`, [workspaceId]);
    const { rows } = await pool.query(`DELETE FROM workspaces WHERE id = $1 RETURNING organization_id`, [workspaceId]);
    const orgId = rows[0]?.organization_id;
    if (orgId) await pool.query(`DELETE FROM organizations WHERE id = $1`, [orgId]);
    const ownerId = OWNER_BY_WORKSPACE[workspaceId];
    if (ownerId) await pool.query(`DELETE FROM users WHERE id = $1`, [ownerId]);
}

/**
 * Clean up both test workspaces
 */
export async function cleanupTestWorkspaces(): Promise<void> {
    await Promise.all([deleteWorkspace(WORKSPACE_A.id), deleteWorkspace(WORKSPACE_B.id)]);
}

/**
 * Clean up a single workspace
 */
export async function cleanupWorkspace(workspaceId: string): Promise<void> {
    await deleteWorkspace(workspaceId);
}
