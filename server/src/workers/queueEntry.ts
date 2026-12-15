/**
 * Queue-worker entry point.
 *
 * Boots only:
 *   - BullMQ / Redis queue consumers (audit, citation, tracking, dataset-visibility, etc.)
 *   - Shared scheduler (cron-style periodic sweeps)
 *
 * Does NOT load:
 *   - Express / HTTP server
 *   - MCP / x402 routes
 *   - Authentication middleware
 *   - Payment keys
 *
 * Concurrency / timeout limits read from env:
 *   QUEUE_CONCURRENCY    (default: 5)
 *   JOB_TIMEOUT_MS       (default: 120000)
 *   MAX_PAGES_PER_JOB    (default: 500)
 */

import '../config/bootstrapEnv.js'; // must be first — loads dotenv + env aliases
import * as Sentry from '@sentry/node';
import { startAuditWorkerLoop, stopAuditWorkerLoop } from './auditWorker.js';
import { startPaidAuditWorker, stopPaidAuditWorker } from './paidAuditWorker.js';
import { startPaidJobsRecoveryWorker, stopPaidJobsRecoveryWorker } from './paidJobsRecoveryWorker.js';
import { startCitationWorker, stopCitationWorker } from './citationWorker.js';
import { startCitationVerificationWorker, stopCitationVerificationWorker } from './citationVerificationWorker.js';
import { startCiteLedgerWorker, stopCiteLedgerWorker } from './citeLedgerWorker.js';
import startEmbeddingEnrichmentWorker from './embeddingEnrichmentWorker.js';
let _embeddingWorker: ReturnType<typeof startEmbeddingEnrichmentWorker> | null = null;

// ── Sentry ────────────────────────────────────────────────────────────────────
if (process.env.SENTRY_DSN) {
    Sentry.init({
        dsn: process.env.SENTRY_DSN,
        environment: process.env.NODE_ENV || 'development',
        tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.05 : 0,
    });
    console.log('[queue-worker] Sentry initialized');
}

// ── Global error handlers ─────────────────────────────────────────────────────
process.on('uncaughtException', (err) => {
    console.error('[queue-worker] uncaughtException — terminating:', err);
    if (process.env.SENTRY_DSN) Sentry.captureException(err);
    process.exit(1);
});
process.on('unhandledRejection', (reason) => {
    console.error('[queue-worker] unhandledRejection:', reason);
    if (process.env.SENTRY_DSN) Sentry.captureException(reason as Error);
});

// ── Cost firewall: read from env so Railway vars act as guardrails ────────────
const QUEUE_CONCURRENCY = parseInt(process.env.QUEUE_CONCURRENCY || '5', 10);
const JOB_TIMEOUT_MS = parseInt(process.env.JOB_TIMEOUT_MS || '120000', 10);
const MAX_PAGES_PER_JOB = parseInt(process.env.MAX_PAGES_PER_JOB || '500', 10);

console.log('[queue-worker] Starting with limits:', {
    QUEUE_CONCURRENCY,
    JOB_TIMEOUT_MS,
    MAX_PAGES_PER_JOB,
});

// ── Start queue consumers ──────────────────────────────────────────────────
startAuditWorkerLoop();
startPaidAuditWorker();
startPaidJobsRecoveryWorker();
startCitationWorker();
// cite-ledger consumer: server.ts starts it alongside the citation workers;
// keep the two entry points consuming the same citation queues.
void startCiteLedgerWorker().catch((err) => {
    console.warn('[queue-entry] cite-ledger worker failed to start:', (err as Error)?.message || err);
});
try {
    startCitationVerificationWorker();
} catch (err) {
    console.warn('[queue-entry] citation verification worker failed to start:', (err as Error)?.message || err);
}
// optional embedding enrichment worker
try {
    _embeddingWorker = startEmbeddingEnrichmentWorker();
} catch (err) {
    console.warn('[queue-entry] embedding enrichment worker failed to start:', (err as Error)?.message || err);
}

// ── Graceful shutdown ─────────────────────────────────────────────────────────
const gracefulShutdown = (signal: string) => {
    console.log(`[queue-worker] ${signal} — draining in-flight jobs…`);
    Promise.all([
        stopAuditWorkerLoop(JOB_TIMEOUT_MS),
        stopPaidAuditWorker(JOB_TIMEOUT_MS),
        stopPaidJobsRecoveryWorker(),
        stopCitationWorker(),
        stopCiteLedgerWorker(),
        stopCitationVerificationWorker(JOB_TIMEOUT_MS),
    ]).then(() => {
        try { _embeddingWorker?.close?.(); } catch { };
    })
        .then(() => process.exit(0))
        .catch(() => process.exit(1));
};
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
