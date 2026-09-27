/**
 * Phase 1 Dedicated BullMQ Worker Process
 *
 * This entrypoint owns exactly six homogeneous BullMQ consumers. Every factory
 * returns the concrete lifecycle resource that the harness awaits and closes.
 *
 * Consumer set (Phase 1 core queues only):
 * - analyze-compiler
 * - cite-ledger
 * - dataset-visibility
 * - graphrag-index
 * - domain-audit-page
 * - tracking
 *
 * Excluded from Phase 1:
 * - scheduled rescans require the server-local analysis callback
 * - embedding enrichment has a different ownership contract
 * - audit/recovery loops use custom polling and lifecycle behavior
 * - fix/pr/competitor/citation-verification/raw-document workers have separate
 *   startup or external-side-effect constraints
 *
 * This process must NOT share the same Node process as the API/server.
 * Deploy as a separate Railway worker container or PM2 process.
 */

import '../../config/bootstrapEnv.js'; // loads dotenv + normalizes env aliases (must be first)
import { pathToFileURL } from 'node:url';
import type { ConnectionOptions } from 'bullmq';
import { requireBullMQConnection } from '../../infra/queues/connection.js';
import {
    createWorkerHarness,
    type WorkerDefinition,
    type WorkerLogger,
} from '../workerHarness.js';
import { runWorkerProcess } from '../workerProcess.js';
import { createAnalyzeCompilerWorker } from '../analyzeCompilerWorker.js';
import { createCiteLedgerWorker } from '../citeLedgerWorker.js';
import { createDatasetVisibilityWorker } from '../datasetVisibilityWorker.js';
import { createGraphRagWorker } from '../graphRagWorker.js';
import { createDomainAuditWorker } from '../domainAuditWorker.js';
import { createTrackingWorker } from '../trackingWorker.js';

function makeLogger(): WorkerLogger {
    return {
        info: (_fields: Record<string, unknown>) => { },
        error: (_fields: Record<string, unknown>) => { },
    };
}

/** Build the Phase 1 homogeneous worker definitions. */
export function buildDefinitions(_logger: WorkerLogger): WorkerDefinition[] {
    const connection = requireBullMQConnection();

    return [
        { role: 'analyze-compiler', create: () => createAnalyzeCompilerWorker(connection) },
        { role: 'cite-ledger', create: () => createCiteLedgerWorker(connection) },
        { role: 'dataset-visibility', create: () => createDatasetVisibilityWorker(connection) },
        { role: 'graphrag-index', create: () => createGraphRagWorker(connection) },
        { role: 'domain-audit-page', create: () => createDomainAuditWorker(connection) },
        { role: 'tracking', create: () => createTrackingWorker(connection) },
    ];
}

/** Entry point for the dedicated BullMQ process. */
export async function main(): Promise<void> {
    const logger = makeLogger();
    const harness = createWorkerHarness({
        definitions: buildDefinitions(logger),
        logger,
        startTimeoutMs: Number(process.env.BULLMQ_START_TIMEOUT_MS ?? '30000'),
    });
    const workerProcess = runWorkerProcess({
        harness,
        logger,
        shutdownTimeoutMs: Number(process.env.BULLMQ_SHUTDOWN_TIMEOUT_MS ?? '25000'),
        forceExitGraceMs: Number(process.env.BULLMQ_FORCE_EXIT_GRACE_MS ?? '5000'),
    });

    await workerProcess.ready;
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
    void main();
}