/**
 * paidJobsRecoveryWorker.ts
 *
 * Periodically recovers stale `processing` paid_jobs rows and emits structured
 * logs. Safe to run on multiple worker instances concurrently.
 */

import { recoverStaleJobs } from '../services/paidJobsService.js';

const RECOVERY_INTERVAL_MS = parseInt(process.env.PAID_JOB_RECOVERY_INTERVAL_MS || '60000', 10);
const LEASE_MINUTES = parseInt(process.env.PAID_JOB_LEASE_MINUTES || '10', 10);

let interval: ReturnType<typeof setInterval> | null = null;

export function startPaidJobsRecoveryWorker(): void {
    if (interval) return;
    console.log('[PaidJobsRecoveryWorker] Starting — interval_ms=', RECOVERY_INTERVAL_MS, 'lease_min=', LEASE_MINUTES);

    // Run once immediately at startup
    (async () => {
        try {
            const recovered = await recoverStaleJobs(LEASE_MINUTES);
            console.log('[PaidJobsRecoveryWorker] initial recovery complete', { recoveredCount: recovered.length });
        } catch (err: any) {
            console.warn('[PaidJobsRecoveryWorker] initial recovery failed:', err?.message || err);
        }
    })();

    interval = setInterval(async () => {
        try {
            const recovered = await recoverStaleJobs(LEASE_MINUTES);
            if (recovered.length > 0) {
                console.log('[PaidJobsRecoveryWorker] recovered stale jobs', { count: recovered.length });
            }
        } catch (err: any) {
            console.warn('[PaidJobsRecoveryWorker] periodic recovery failed:', err?.message || err);
        }
    }, RECOVERY_INTERVAL_MS);
}

export function stopPaidJobsRecoveryWorker(): void {
    if (!interval) return;
    clearInterval(interval);
    interval = null;
}

export default startPaidJobsRecoveryWorker;
