import '../config/bootstrapEnv.js'; // loads dotenv + normalizes env aliases (must be first)
import { pathToFileURL } from 'url';
import * as Sentry from '@sentry/node';
import { startScheduler, stopScheduler } from '../services/scheduler.js';
import { startAuditWorkerLoop, stopAuditWorkerLoop } from './auditWorker.js';

// ── Worker entry point ────────────────────────────────────────────────────────
// Starts the background scheduler (cron jobs, periodic sweeps) and the
// main audit worker polling loop. This is the standard worker process used
// in production (Railway worker service) and local development.
//
// Previously named bix.worker.ts — renamed to worker.ts because "BIX" is
// the mobile app product name, not the worker role. This file has no
// BIX-mobile-specific wiring; it is the general background worker entry point.

// Initialize Sentry for error tracking
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || 'production',
    tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 0.0,
  });
  console.log('[worker] Sentry initialized');
} else {
  console.warn('[worker] SENTRY_DSN not configured — error tracking disabled');
}

// Global error handlers
process.on('uncaughtException', (err) => {
  console.error('[worker uncaughtException] Fatal error, terminating:', err);
  if (process.env.SENTRY_DSN) Sentry.captureException(err);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  console.error('[worker unhandledRejection]', reason);
  if (process.env.SENTRY_DSN) Sentry.captureException(reason);
});

const isMainModule = (() => {
  const entry = process.argv[1];
  return Boolean(entry) && import.meta.url === pathToFileURL(entry).href;
})();

if (isMainModule) {
  console.log('[worker] Starting scheduler + audit worker loop');
  startScheduler();
  startAuditWorkerLoop();

  const gracefulShutdown = async (signal: string) => {
    console.log(`[worker] ${signal} — stopping scheduler, then draining audit jobs...`);
    try { await stopScheduler(); } catch { /* best-effort */ }
    stopAuditWorkerLoop(30_000).then(() => process.exit(0)).catch(() => process.exit(1));
  };
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
}
