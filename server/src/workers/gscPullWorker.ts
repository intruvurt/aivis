import { setInterval } from 'timers';
import { listUserProperties, snapshotProperty } from '../modules/gsc-intelligence/gsc.service.js';
import { getPool } from '../services/postgresql.js';

let intervalId: NodeJS.Timeout | null = null;

export async function runGscPullOnce(): Promise<void> {
  const pool = getPool();
  try {
    // Find all active properties across users and run a lightweight snapshot.
    // For now use the existing module functions; later replace with incremental pulls.
    // NOTE: listUserProperties requires a userId — here we query gsc_properties directly
    const props = await pool.query(
      `SELECT id AS property_id, user_id FROM gsc_properties WHERE is_active = TRUE`,
      []
    );

    for (const row of props.rows) {
      try {
        // Fire-and-forget snapshot; this will create gsc_snapshots and related rows.
        // We call snapshotProperty from the module which handles token refresh and snapshot orchestration.
        // eslint-disable-next-line no-await-in-loop
        await snapshotProperty(row.user_id, row.property_id);
      } catch (err) {
        console.error('[gscPullWorker] snapshot failed for property %s: %s', row.property_id, err);
      }
    }
  } catch (err) {
    console.error('[gscPullWorker] runOnce error:', err);
  }
}

export function startGscPullWorker(options?: { intervalMs?: number }) {
  const intervalMs = options?.intervalMs ?? 1000 * 60 * 60; // default hourly
  if (intervalId) return;
  intervalId = setInterval(() => {
    runGscPullOnce().catch((e) => console.error('[gscPullWorker] uncaught:', e));
  }, intervalMs);
  // Run once immediately
  void runGscPullOnce();
  console.log('[gscPullWorker] started; intervalMs=%d', intervalMs);
}

export function stopGscPullWorker() {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
}

export default runGscPullOnce;
