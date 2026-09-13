/**
 * Workspace Fixture for P0 Integration Tests
 * 
 * Creates test workspaces and users in the database.
 * Includes cleanup helpers for test isolation.
 */

import { getPool } from '../../services/postgresql.js';
import { WORKSPACE_A, USER_A, WORKSPACE_B, USER_B } from './auth.fixture.js';

export interface WorkspaceTestFixture {
    workspaceId: string;
    userId: string;
    workspaceName: string;
    userEmail: string;
}

/**
 * Create a test workspace in database
 */
async function createWorkspace(
    workspaceId: string,
    workspaceName: string,
    orgId: string
): Promise<void> {
    const pool = getPool();

    try {
        await pool.query(
            `INSERT INTO workspaces (id, name, org_id, created_at, updated_at)
       VALUES ($1, $2, $3, NOW(), NOW())
       ON CONFLICT (id) DO NOTHING`,
            [workspaceId, workspaceName, orgId]
        );
    } catch (err: any) {
        console.error(`[fixture] Failed to create workspace ${workspaceName}:`, err.message);
        throw err;
    }
}

/**
 * Create a test user in database
 */
async function createUser(
    userId: string,
    userEmail: string,
    workspaceId: string
): Promise<void> {
    const pool = getPool();

    try {
        await pool.query(
            `INSERT INTO users (id, email, workspace_id, created_at, updated_at)
       VALUES ($1, $2, $3, NOW(), NOW())
       ON CONFLICT (id) DO NOTHING`,
            [userId, userEmail, workspaceId]
        );
    } catch (err: any) {
        console.error(`[fixture] Failed to create user ${userEmail}:`, err.message);
        throw err;
    }
}

/**
 * Create Workspace A with User A
 */
export async function setupWorkspaceA(): Promise<WorkspaceTestFixture> {
    await createWorkspace(WORKSPACE_A.id, WORKSPACE_A.name, WORKSPACE_A.orgId);
    await createUser(USER_A.id, USER_A.email, WORKSPACE_A.id);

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
    await createWorkspace(WORKSPACE_B.id, WORKSPACE_B.name, WORKSPACE_B.orgId);
    await createUser(USER_B.id, USER_B.email, WORKSPACE_B.id);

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

/**
 * Delete a workspace and all related data (cascading)
 */
async function deleteWorkspace(workspaceId: string): Promise<void> {
    const pool = getPool();

    try {
        // Delete in reverse dependency order
        await pool.query(`DELETE FROM public_report_links WHERE audit_id IN (SELECT id FROM audits WHERE workspace_id = $1)`, [workspaceId]);
        await pool.query(`DELETE FROM audits WHERE workspace_id = $1`, [workspaceId]);
        await pool.query(`DELETE FROM users WHERE workspace_id = $1`, [workspaceId]);
        await pool.query(`DELETE FROM workspaces WHERE id = $1`, [workspaceId]);
    } catch (err: any) {
        console.error(`[fixture] Failed to cleanup workspace ${workspaceId}:`, err.message);
        throw err;
    }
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
