import type { Request, Response, NextFunction } from 'express';
import { executeTransaction } from '../services/postgresql.js';
import { IS_PRODUCTION } from '../config/runtime.js';
import { reserveUsage } from '../services/usageLedger.js';

function getUserId(req: Request): string | null {
  return req.user?.id || req.userId || null;
}

/**
 * Increment usage synchronously before the handler runs.
 * This ensures usage is always counted - never lost in fire-and-forget.
 * In production, metering failures fail closed by default.
 */
export async function incrementUsage(req: Request, res: Response, next: NextFunction) {
  if (req.usageSkipIncrement) return next();
  if (req.usingPackCredits) return next();

  const userId = getUserId(req);
  if (!userId) return next();

  if (
    !IS_PRODUCTION &&
    userId === '00000000-0000-0000-0000-000000000000'
  ) {
    return next();
  }

  // If ledger reservation is enabled, create a reserved UsageEvent and attach
  // the reservation id to the request so the pipeline/workers can commit/release
  // explicitly. This avoids one-way side-effects for long-running jobs.
  const ledgerEnabled = String(process.env.USAGE_LEDGER_RESERVATION ?? 'false').toLowerCase() === 'true';
  if (ledgerEnabled) {
    try {
      const headerName = (process.env.USAGE_REQUEST_ID_HEADER || 'x-aivis-request-id').toLowerCase();
      const requestId = (req.headers as any)[headerName] || (req as any).traceId || undefined;
      const finalRequestId = requestId || (globalThis as any).crypto?.randomUUID?.() || String(Date.now()) + '-' + Math.random().toString(36).slice(2, 8);

      const reservation = await reserveUsage({
        userId,
        organizationId: (req.organization && req.organization.id) || undefined,
        requestId: finalRequestId,
        feature: 'visibility_audit',
        units: 1,
        metadata: { route: req.path },
      });

      if (reservation && reservation.id) {
        (req as any).usageReservationId = reservation.id;
      }
      return next();
    } catch (err: any) {
      console.error('[incrementUsage] ledger reservation failed:', err?.message || err);
      const failClosed = String(
        process.env.USAGE_METERING_FAIL_CLOSED ?? (IS_PRODUCTION ? 'true' : 'false')
      ).toLowerCase() === 'true';

      if (failClosed) {
        return res.status(503).json({
          error: 'Usage metering is temporarily unavailable',
          code: 'USAGE_METERING_UNAVAILABLE',
        });
      }
      return next();
    }
  }

  try {
    await executeTransaction(async (client: any) => {
      await client.query(
        `
        INSERT INTO usage_daily (user_id, date, requests)
        VALUES ($1, CURRENT_DATE, 1)
        ON CONFLICT (user_id, date)
        DO UPDATE SET requests = usage_daily.requests + 1
        `,
        [userId]
      );
    });
    // Track how many usage_daily increments this request made so a
    // non-billable outcome (e.g. a SYNTHETIC fallback audit) can refund them.
    (req as any).usageDailyIncrements = Number((req as any).usageDailyIncrements || 0) + 1;
  } catch (err: any) {
    console.error('[incrementUsage] CRITICAL: Metering write failed:', err?.message || err);
    const failClosed = String(
      process.env.USAGE_METERING_FAIL_CLOSED ?? (IS_PRODUCTION ? 'true' : 'false')
    ).toLowerCase() === 'true';

    if (failClosed) {
      return res.status(503).json({
        error: 'Usage metering is temporarily unavailable',
        code: 'USAGE_METERING_UNAVAILABLE',
      });
    }
  }

  next();
}
