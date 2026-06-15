import '../config/bootstrapEnv.js'; // loads dotenv + normalizes env aliases (must be first)
import { pathToFileURL } from 'url';
import { startScheduler } from '../services/scheduler.js';
import { startAuditWorkerLoop, stopAuditWorkerLoop } from './auditWorker.js';

// ── Worker entry point ────────────────────────────────────────────────────────
// Starts the background scheduler (cron jobs, periodic sweeps) and the
// main audit worker polling loop. This is the standard worker process used
// in production (Railway worker service) and local development.
//
// Previously named bix.worker.ts — renamed to worker.ts because "BIX" is
// the mobile app product name, not the worker role. This file has no
// BIX-mobile-specific wiring; it is the general background worker entry point.

const isMainModule = (() => {
    const entry = process.argv[1];
    return Boolean(entry) && import.meta.url === pathToFileURL(entry).href;
})();

if (isMainModule) {
    console.log('[worker] Starting scheduler + audit worker loop');
    startScheduler();
    startAuditWorkerLoop();

    const gracefulShutdown = (signal: string) => {
        console.log(`[worker] ${signal} — draining in-flight audit jobs before exit...`);
        stopAuditWorkerLoop(30_000).then(() => process.exit(0)).catch(() => process.exit(1));
    };
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));
    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
}
