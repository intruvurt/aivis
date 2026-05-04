import { getPool } from './postgresql.js';

const ENABLED = String(process.env.EXTRACTION_CACHE_CLEANUP_ENABLED || 'true').toLowerCase() === 'true';
const INTERVAL_MS = Math.max(
  60_000,
  Number(process.env.EXTRACTION_CACHE_CLEANUP_INTERVAL_MS || 6 * 60 * 60 * 1000),
);
const RETENTION_DAYS = Math.max(
  1,
  Number(process.env.EXTRACTION_CACHE_RETENTION_DAYS || 30),
);

let cleanupTimer: ReturnType<typeof setInterval> | null = null;

async function runCleanupOnce(): Promise<number> {
  try {
    const res = await getPool().query(
      `DELETE FROM extraction_cache
       WHERE created_at < NOW() - ($1 || ' days')::interval`,
      [RETENTION_DAYS],
    );
    return Number(res.rowCount || 0);
  } catch (err: any) {
    const message = String(err?.message || err || '');
    // Non-fatal while rolling out migration to all environments.
    if (/relation .*extraction_cache.* does not exist/i.test(message)) {
      console.warn('[ExtractionCacheCleanup] extraction_cache table missing; cleanup skipped');
      return 0;
    }
    console.warn(`[ExtractionCacheCleanup] cleanup failed (non-fatal): ${message}`);
    return 0;
  }
}

export function startExtractionCacheCleanupLoop(): void {
  if (!ENABLED) {
    console.log('[ExtractionCacheCleanup] Disabled by EXTRACTION_CACHE_CLEANUP_ENABLED=false');
    return;
  }
  if (cleanupTimer) return;

  cleanupTimer = setInterval(() => {
    runCleanupOnce()
      .then((deleted) => {
        if (deleted > 0) {
          console.log(
            `[ExtractionCacheCleanup] deleted=${deleted} retention_days=${RETENTION_DAYS}`,
          );
        }
      })
      .catch(() => {
        // runCleanupOnce already handles internal logging.
      });
  }, INTERVAL_MS);

  if (cleanupTimer && typeof cleanupTimer === 'object' && 'unref' in cleanupTimer) {
    cleanupTimer.unref();
  }

  // Run one pass on startup so long-running instances do not keep stale rows for hours.
  void runCleanupOnce();

  console.log(
    `[ExtractionCacheCleanup] started interval_ms=${INTERVAL_MS} retention_days=${RETENTION_DAYS}`,
  );
}

export function stopExtractionCacheCleanupLoop(): void {
  if (!cleanupTimer) return;
  clearInterval(cleanupTimer);
  cleanupTimer = null;
}
