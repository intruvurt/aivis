/**
 * Meters model attribution calls through the credit ledger.
 *
 * Each model call reserves credits first, commits them once the model has answered,
 * and releases the reservation if the call fails. If the account cannot cover the
 * check, no model call is made and the call fails, so the verdict stays unresolved.
 * Deterministic checks never reach this wrapper, so they cost nothing.
 */
import { reserveCredits, commitReservedUsage, releaseReservation } from './creditLedger.js';
import type { ModelCaller } from './attributionModelCheck.js';

export const ATTRIBUTION_CHECK_CREDITS_DEFAULT = 1;

export function attributionCheckCredits(): number {
  const n = Number(process.env.ATTRIBUTION_CHECK_CREDITS);
  return Number.isFinite(n) && n > 0 ? n : ATTRIBUTION_CHECK_CREDITS_DEFAULT;
}

export class AttributionCreditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AttributionCreditError';
  }
}

export function meteredModelCaller(userId: string, scanId: string, call: ModelCaller): ModelCaller {
  return async (args) => {
    const requestId = `attribution:${scanId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
    const reserve = await reserveCredits({
      userId,
      amount: attributionCheckCredits(),
      requestId,
      source: 'system',
      ttlSeconds: 300,
    });
    if (!reserve.reserved || !reserve.reservationId) {
      throw new AttributionCreditError('insufficient_credits');
    }
    const reservationId = reserve.reservationId;
    let output: string;
    try {
      output = await call(args);
    } catch (err) {
      await releaseReservation(reservationId).catch(() => undefined);
      throw err;
    }
    await commitReservedUsage({
      reservationId,
      userId,
      requestId,
      reason: 'attribution_model_check',
      metadata: { scanId, model: args.model },
    });
    return output;
  };
}
