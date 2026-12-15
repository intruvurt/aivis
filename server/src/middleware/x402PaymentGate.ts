/**
 * middleware/x402PaymentGate.ts — x402 (HTTP 402) Payment Protocol Support
 *
 * Enables AI agents to pay for API access via x402 protocol.
 * Supports both blockchain payments (EVM/SVM) and traditional payment methods.
 *
 * Reference: https://x402.org
 */

import { Request, Response, NextFunction } from "express";
import httpFetch from "../lib/httpClient.js";
import { buildFacilitatorConfig, getCdpApiKey, isCdpFacilitator } from "../lib/x402FacilitatorAuth.js";
import {
  X402_NETWORK,
  X402_FACILITATOR_URL,
  AIVIS_WALLET,
  validateX402ConfigOrThrow,
} from "../mcp/paymentConfig.js";

export interface X402PaymentConfig {
  enabled: boolean;
  facilitatorUrl?: string;
  walletAddress?: string;
  supportedChains: ("evm" | "svm")[];
  costPerRequest?: number; // microCredits
}

// Configuration from environment / canonical payment config
const x402Config: X402PaymentConfig = {
  enabled: process.env.X402_ENABLED === "true",
  facilitatorUrl: process.env.X402_FACILITATOR_URL || X402_FACILITATOR_URL,
  walletAddress: process.env.X402_WALLET_ADDRESS || process.env.PAYMENT_WALLET_ADDRESS || AIVIS_WALLET,
  supportedChains: (process.env.X402_SUPPORTED_CHAINS || "evm,svm")
    .split(",")
    .map((chain) => chain.trim().toLowerCase())
    .filter((chain): chain is "evm" | "svm" => chain === "evm" || chain === "svm"),
  costPerRequest: parseInt(process.env.X402_COST_PER_REQUEST || "100", 10),
};

if (!x402Config.supportedChains.length) {
  x402Config.supportedChains = ["evm", "svm"];
}

if (x402Config.enabled) {
  try {
    validateX402ConfigOrThrow();
  } catch (err: any) {
    console.error("[x402] canonical config validation failed:", err?.message || err);
  }
}

/**
 * Check if request has valid payment or payment exemption.
 * Returns true if payment is satisfied or not required.
 */
function hasValidPayment(req: Request): boolean {
  // Payment proof verified by verifyX402Payment middleware upstream
  const verifiedPayment = !!(req as any).paymentVerification;

  // Authenticated users (req.user set by authRequired middleware) get free tier
  const isAuthenticated = !!(req as any).user?.id;

  return verifiedPayment || isAuthenticated;
}

/**
 * Build x402 payment requirement response
 */
function buildPaymentRequirement(req: Request, config: X402PaymentConfig) {
  const facilitator = config.facilitatorUrl || X402_FACILITATOR_URL;
  const wallet = config.walletAddress || AIVIS_WALLET || "unknown";
  const chains = config.supportedChains.join(",");

  // Include the canonical network in the response body when useful for discovery
  const canonicalNetwork = X402_NETWORK;

  return {
    status: 402,
    headers: {
      "Content-Type": "application/json",
      "Accept-Payment": `x402; facilitator="${facilitator}"; wallet="${wallet}"; chains="${chains}"`,
      "X-Payment-Required": "true",
    },
    body: {
      error: "payment_required",
      message: "Payment required to access this endpoint",
      x402: {
        facilitator,
        wallet,
        network: canonicalNetwork,
        supported_chains: config.supportedChains,
        cost: {
          amount: config.costPerRequest || 100,
          unit: "microcredits",
          description: "Per-request API cost for non-authenticated clients",
        },
        payment_methods: [
          {
            type: "blockchain",
            chains: config.supportedChains,
            description: "Pay with cryptocurrency via x402 protocol",
          },
          {
            type: "credit_card",
            endpoint: "https://api.aivis.biz/api/billing/stripe",
            description: "Purchase credit pack via Stripe",
          },
          {
            type: "oauth",
            endpoint: "https://api.aivis.biz/api/oauth",
            scopes: ["read:audits", "read:analytics"],
            description: "Register as authenticated user for free tier",
          },
        ],
        learn_more: "https://x402.org",
      },
    },
  };
}

/**
 * Express middleware that checks payment requirement and returns 402 if needed.
 * Apply to protected routes that should require payment.
 *
 * Usage:
 *   app.get('/api/premium-endpoint', x402PaymentGate(), handler);
 */
export function x402PaymentGate() {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!x402Config.enabled) {
      // x402 disabled, skip payment check
      return next();
    }

    // Check if request has valid payment proof
    if (hasValidPayment(req)) {
      // Payment satisfied or user authenticated, continue
      return next();
    }

    // Payment required
    const requirement = buildPaymentRequirement(req, x402Config);

    // Set response headers
    Object.entries(requirement.headers).forEach(([key, value]) => {
      res.setHeader(key, value);
    });

    // Return 402 with payment requirement details
    return res.status(402).json(requirement.body);
  };
}

/**
 * Middleware that logs payment events for analytics
 */
export function logPaymentEvents() {
  return (req: Request, res: Response, next: NextFunction) => {
    const originalJson = res.json;

    res.json = function (body: any) {
      if (res.statusCode === 402) {
        const paymentEvent = {
          timestamp: new Date().toISOString(),
          event: "payment_required",
          path: req.path,
          method: req.method,
          client_ip: req.ip,
          user_agent: req.headers["user-agent"],
          x402_enabled: x402Config.enabled,
        };

        // Log to structured logger
        console.log("[x402] Payment gateway triggered", paymentEvent);
      }

      return originalJson.call(this, body);
    };

    next();
  };
}

/**
 * Middleware that verifies x402 payment proof
 */
export async function verifyX402Payment(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const paymentProof = req.headers["x402-proof"] || req.headers["x-payment-proof"];

  if (!paymentProof) {
    return next(); // No proof, skip verification
  }

  try {
    // Verify payment proof with facilitator
    const facilitator = x402Config.facilitatorUrl || "https://x402.io/facilitator";
    const verifyUrl = `${facilitator}/verify`;
    const facilitatorConfig = buildFacilitatorConfig(facilitator);
    const authHeaders = facilitatorConfig.createAuthHeaders
      ? (await facilitatorConfig.createAuthHeaders()).verify
      : {};

    const response = await httpFetch(verifyUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({
        proof: paymentProof,
        endpoint: req.path,
        method: req.method,
      }),
      timeoutMs: 10_000,
      attempts: 2,
    });

    if (response.ok) {
      const verification = await response.json();
      (req as any).paymentVerification = verification;
      return next();
    }

    return res.status(402).json({
      error: "payment_verification_failed",
      message: "Payment proof could not be verified",
    });
  } catch (err) {
    console.error("[x402] Payment verification error:", err);
    return res.status(402).json({
      error: "payment_verification_error",
      message: "Payment verification service temporarily unavailable",
    });
  }
}

export { x402Config };

/**
 * True only when x402 payments can actually settle: X402_ENABLED is on and,
 * for Coinbase's CDP facilitator, the CDP API key pair is present (without it
 * every facilitator call 401s). Used by public discovery documents so they
 * don't advertise payments that would fail. Deliberately NOT used by
 * x402PaymentGate itself, which must stay on whenever X402_ENABLED is set.
 */
export function isX402SettlementReady(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!x402Config.enabled) return false;
  const facilitator = String(x402Config.facilitatorUrl || "");
  return !isCdpFacilitator(facilitator) || getCdpApiKey(env) !== null;
}
