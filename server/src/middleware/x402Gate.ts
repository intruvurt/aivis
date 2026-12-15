/**
 * x402 Payment Gate, agent-native HTTP micropayments (x402 protocol).
 *
 * Returns a spec-compliant HTTP 402 with `accepts` payment requirements so AI
 * agents can discover how to pay (scheme, network, asset, amount, payTo). Gated
 * entirely by env, a ZERO-RISK no-op until explicitly enabled:
 *
 *   X402_ENABLED=true                 # master switch (default: OFF)
 *   X402_WALLET_ADDRESS=<payTo>       # receiving wallet (default: configured Solana wallet)
 *   X402_NETWORK=solana:<caip2-ref>   # CAIP-2 network id (default: Solana mainnet)
 *   X402_ASSET=<usdc-mint>            # payment asset / USDC mint (default: Solana mainnet USDC)
 *   X402_SCHEME=exact                 # payment scheme (default: exact)
 *   X402_FACILITATOR_URL=<url>        # facilitator that verifies/settles payments
 *
 * IMPORTANT, verification status: this gate ADVERTISES payment requirements
 * (the discoverable half of x402). Cryptographic verification + settlement of a
 * submitted X-PAYMENT proof requires a working facilitator and has NOT been
 * end-to-end tested. Until that is wired and tested, keep X402_ENABLED off on
 * routes you don't want to hard-gate. When enabled, requests WITHOUT an
 * X-PAYMENT header get a 402; requests WITH one are passed through (the
 * facilitator-backed verification step is the documented follow-up).
 */

import type { Request, Response, NextFunction, RequestHandler } from "express";
import { AGENT_ACTION_PRICING } from "./agentMeteringGate.js";
import { X402_NETWORK, AIVIS_WALLET, X402_SCHEME, validateX402ConfigOrThrow } from "../mcp/paymentConfig.js";
import { isX402SettlementReady } from "./x402PaymentGate.js";
const DEFAULT_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const USDC_DECIMALS = 6;

function isTruthy(v: unknown): boolean {
  return /^(1|true|yes|on)$/i.test(String(v ?? "").trim());
}

function x402Config() {
  // Perform validation on the canonical config to catch obvious misconfiguration.
  try {
    validateX402ConfigOrThrow();
  } catch (e: any) {
    // Do not crash the process here; surface an explicit warning so operators
    // can fix env vars before enabling x402 routes.
    console.error('[x402] configuration validation failed:', e?.message || e);
  }

  return {
    enabled: isTruthy(process.env.X402_ENABLED),
    wallet: String(process.env.X402_WALLET_ADDRESS || AIVIS_WALLET).trim(),
    network: String(process.env.X402_NETWORK || X402_NETWORK).trim(),
    asset: String(process.env.X402_ASSET || DEFAULT_USDC_MINT).trim(),
    scheme: String(process.env.X402_SCHEME || X402_SCHEME || "exact").trim(),
    facilitatorUrl: String(process.env.X402_FACILITATOR_URL || "").trim(),
  };
}

/** "$0.05" → "50000" (atomic USDC units, 6 decimals). */
function usdToAtomic(usd: string): string {
  const n = Number(String(usd).replace(/[^0-9.]/g, "")) || 0;
  return String(Math.round(n * 10 ** USDC_DECIMALS));
}

/**
 * Express middleware: require x402 payment for the given metered action when
 * enabled; otherwise a pass-through. Never throws, never hard-blocks unless
 * X402_ENABLED is explicitly set.
 */
export function x402Gate(actionKey: keyof typeof AGENT_ACTION_PRICING): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    const cfg = x402Config();
    const action = AGENT_ACTION_PRICING[actionKey];
    if (!cfg.enabled || !cfg.wallet || !action) {
      next();
      return;
    }
    // Signed-in accounts are billed by plan + agent metering, never by x402.
    // And when payments can't settle (e.g. CDP keys missing) a 402 would be a
    // dead end, so the account path is the only one.
    if ((req as any).user?.id || !isX402SettlementReady()) {
      next();
      return;
    }

    // A submitted payment proof is honored at the handler layer; facilitator-backed
    // verification is the documented follow-up. Without a proof, return 402.
    const hasPayment = Boolean(req.headers["x-payment"]);
    if (hasPayment) {
      next();
      return;
    }

    const resource = `https://api.aivis.biz${req.originalUrl.split("?")[0]}`;
    res.status(402).json({
      x402Version: 1,
      accepts: [
        {
          scheme: cfg.scheme,
          network: cfg.network,
          maxAmountRequired: usdToAtomic(action.usd_equivalent),
          resource,
          description: action.label,
          mimeType: "application/json",
          payTo: cfg.wallet,
          maxTimeoutSeconds: 120,
          asset: cfg.asset,
          extra: { humanReadablePrice: action.usd_equivalent },
        },
      ],
      error: "Payment required. Submit an X-PAYMENT header per the x402 protocol (https://x402.org).",
      ...(cfg.facilitatorUrl ? { facilitator: cfg.facilitatorUrl } : {}),
    });
  };
}

/** Discovery helper, the x402-payable actions + price, for advertisement. */
export function x402PayableActions() {
  return Object.entries(AGENT_ACTION_PRICING)
    .filter(([, a]) => a.x402_payable)
    .map(([key, a]) => ({ action: key, label: a.label, price: a.usd_equivalent }));
}
