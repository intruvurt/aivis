/**
 * Memory consolidation scheduler.
 *
 * Runs the consolidation engine periodically (default every 6 hours) to keep
 * active memory bounded and compress stale/low-value memories into archives.
 */
import { runConsolidation } from './consolidationEngine.js';
import { isDatabaseAvailable } from '../postgresql.js';

const CONSOLIDATION_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
const INITIAL_DELAY_MS = 5 * 60 * 1000; // 5 minutes after startup

let schedulerStarted = false;

/**
 * Start the periodic memory consolidation scheduler. Idempotent.
 */
export function startMemoryConsolidationScheduler(): void {
    if (schedulerStarted) return;
    schedulerStarted = true;

    const run = async (label: string): Promise<void> => {
        if (!isDatabaseAvailable()) return;
        try {
            const result = await runConsolidation();
            console.log(
                `[MemoryConsolidation] ${label}: archived=${result.archived.length}, merged=${result.merged}, expired=${result.expired}`
            );
        } catch (err) {
            console.warn('[MemoryConsolidation] cycle failed (non-fatal):', (err as Error).message);
        }
    };

    // Run once after startup (let the system stabilize).
    setTimeout(() => void run('initial'), INITIAL_DELAY_MS);

    // Then repeat on schedule.
    setInterval(() => void run('scheduled'), CONSOLIDATION_INTERVAL_MS);
}

/** Manual trigger for testing or on-demand consolidation. */
export async function triggerConsolidation(): Promise<ReturnType<typeof runConsolidation>> {
    return runConsolidation();
}