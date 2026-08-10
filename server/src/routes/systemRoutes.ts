/**
 * System Routes - Schema Health & Deployment Identity
 * 
 * Provides observable health signals for production monitoring.
 * These endpoints help distinguish process health from application/schema health.
 */

import { Router, Request, Response } from 'express';
import { verifyCriticalSchema } from '../services/postgresql.js';
import { authRequired } from '../middleware/authRequired.js';

const router = Router();

/**
 * GET /api/system/schema-health
 * 
 * Returns detailed schema health status including:
 * - Missing tables/columns
 * - Migration state
 * - Deployment identity
 * 
 * This endpoint turns schema drift from forensic archaeology into an observable health signal.
 */
router.get('/schema-health', authRequired, async (_req: Request, res: Response) => {
    try {
        const { healthy, missingColumns, missingTables } = await verifyCriticalSchema();

        // Get deployment identity from global state (set during startup)
        const deploymentIdentity = (global as any).__deploymentIdentity || {
            commitSha: 'unknown',
            buildTimestamp: 'unknown',
            environment: process.env.NODE_ENV || 'development',
            database: 'unknown',
            migrationStatus: 'unknown',
            schemaStatus: 'unknown',
        };

        const response = {
            status: healthy ? 'healthy' : 'degraded',
            database: healthy ? 'reachable' : 'degraded',
            schema: healthy ? 'healthy' : 'drifted',
            missingTables,
            missingColumns,
            migrationState: deploymentIdentity.migrationStatus || 'unknown',
            build: {
                sha: deploymentIdentity.commitSha,
                timestamp: deploymentIdentity.buildTimestamp,
                environment: deploymentIdentity.environment,
            },
            timestamp: new Date().toISOString(),
        };

        if (!healthy) {
            return res.status(503).json(response);
        }

        return res.json(response);
    } catch (err: any) {
        console.error('[Schema Health] Error:', err.message);
        return res.status(500).json({
            status: 'error',
            database: 'unknown',
            schema: 'error',
            missingTables: [],
            missingColumns: [],
            error: err.message,
            timestamp: new Date().toISOString(),
        });
    }
});

/**
 * GET /api/system/deployment-info
 * 
 * Returns deployment identity without schema verification.
 * Useful for quick health checks and deployment verification.
 */
router.get('/deployment-info', authRequired, (_req: Request, res: Response) => {
    const deploymentIdentity = (global as any).__deploymentIdentity || {
        commitSha: 'unknown',
        buildTimestamp: 'unknown',
        environment: process.env.NODE_ENV || 'development',
        database: 'unknown',
        migrationStatus: 'unknown',
        schemaStatus: 'unknown',
    };

    return res.json({
        ...deploymentIdentity,
        timestamp: new Date().toISOString(),
    });
});

export default router;
