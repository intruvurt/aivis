/**
 * Auth Fixture for P0 Integration Tests
 * 
 * Generates JWT tokens for test workspaces and users.
 */

import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'test-secret-dev-only';

export interface TestAuthContext {
    workspaceId: string;
    userId: string;
    token: string;
}

/**
 * Generate a valid JWT token for a test user
 */
export function generateTestToken(
    userId: string,
    workspaceId: string,
    expiresIn: string = '1h'
): string {
    return jwt.sign(
        {
            sub: userId,
            workspace_id: workspaceId,
        },
        JWT_SECRET,
        { expiresIn }
    );
}

/**
 * Workspace A context (typically owner)
 */
export const WORKSPACE_A = {
    id: 'a0000000-0000-4000-8000-00000000a001',
    name: 'test-workspace-a',
    orgId: 'a0000000-0000-4000-8000-00000000a0a0',
};

/**
 * User in Workspace A
 */
export const USER_A = {
    id: 'a0000000-0000-4000-8000-00000000a456',
    email: 'user-a@test.local',
    workspaceId: WORKSPACE_A.id,
};

/**
 * Auth token for User A in Workspace A
 */
export function getWorkspaceAToken(): TestAuthContext {
    return {
        workspaceId: WORKSPACE_A.id,
        userId: USER_A.id,
        token: generateTestToken(USER_A.id, WORKSPACE_A.id),
    };
}

/**
 * Workspace B context (separate tenant)
 */
export const WORKSPACE_B = {
    id: 'b0000000-0000-4000-8000-00000000b789',
    name: 'test-workspace-b',
    orgId: 'b0000000-0000-4000-8000-00000000b0b0',
};

/**
 * User in Workspace B
 */
export const USER_B = {
    id: 'b0000000-0000-4000-8000-00000000b101',
    email: 'user-b@test.local',
    workspaceId: WORKSPACE_B.id,
};

/**
 * Auth token for User B in Workspace B
 */
export function getWorkspaceBToken(): TestAuthContext {
    return {
        workspaceId: WORKSPACE_B.id,
        userId: USER_B.id,
        token: generateTestToken(USER_B.id, WORKSPACE_B.id),
    };
}

/**
 * Verify a token is valid (for test assertions)
 */
export function verifyTestToken(token: string): any {
    try {
        return jwt.verify(token, JWT_SECRET);
    } catch (err) {
        return null;
    }
}
