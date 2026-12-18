import { consumePackCredits } from "./scanPackCredits.js";

/**
 * Takes one pack credit for an audit that runs past the monthly allowance.
 *
 * usageGate lets a request through on pack credits (req.usingPackCredits) and
 * incrementUsage then skips the monthly counter, so the credit must be taken
 * here, before the audit is queued or run. requestId makes retries of the same
 * request charge once.
 */
export async function chargeAuditPackCredit(args: {
  userId: string;
  requestId: string;
  url: string;
  mode: "async" | "sync";
}): Promise<{ charged: boolean; remaining: number }> {
  const result = await consumePackCredits(args.userId, 1, "audit_pack_credit", {
    requestId: `audit-pack:${args.requestId}`,
    url: args.url,
    mode: args.mode,
  });
  return { charged: result.consumed, remaining: result.remaining };
}

export const PACK_CREDIT_GONE_RESPONSE = {
  error:
    "Your pack credits ran out before this audit could start. Add credits or wait for your monthly audits to reset.",
  code: "INSUFFICIENT_PACK_CREDITS",
} as const;
