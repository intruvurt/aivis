/**
 * P0 Integration Test Fixtures
 * 
 * Central export for all test fixtures.
 * Provides workspace, user, audit, and public link test data.
 */

export * from './auth.fixture.js';
export * from './workspace.fixture.js';
export * from './audit.fixture.js';
export * from './publiclink.fixture.js';

/**
 * Complete P0 test environment setup
 */
export async function setupP0TestEnvironment() {
    const { setupTestWorkspaces } = await import('./workspace.fixture.js');
    return setupTestWorkspaces();
}

/**
 * Clean up P0 test environment
 */
export async function cleanupP0TestEnvironment() {
    const { cleanupTestWorkspaces } = await import('./workspace.fixture.js');
    return cleanupTestWorkspaces();
}
