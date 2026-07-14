// x402 payment middleware using the official @x402/express SDK.
// Exports a factory that builds a pre-configured paymentMiddleware for a
// single route entry so the caller can apply it to any Express router.

import { paymentMiddleware, x402ResourceServer } from '@x402/express';
import { ExactEvmScheme } from '@x402/evm/exact/server';
import { HTTPFacilitatorClient } from '@x402/core/server';
import { X402_NETWORK, AIVIS_WALLET, TOOL_PRICES } from '../mcp/paymentConfig.js';
import type { Router } from 'express';

// Testnet facilitator — swap to CDP URL for mainnet:
//   https://api.cdp.coinbase.com/platform/v2/x402
const FACILITATOR_URL =
    process.env.X402_FACILITATOR_URL || 'https://x402.org/facilitator';

function buildResourceServer() {
    const facilitatorClient = new HTTPFacilitatorClient({ url: FACILITATOR_URL });
    return new x402ResourceServer(facilitatorClient).register(
        X402_NETWORK,
        new ExactEvmScheme(),
    );
}

/**
 * Returns an Express paymentMiddleware for a given tool name + price key.
 * The middleware returns HTTP 402 when no valid payment is present and
 * forwards the request when payment is verified by the facilitator.
 */
export function buildX402Middleware(toolName: keyof typeof TOOL_PRICES) {
    const price = TOOL_PRICES[toolName] ?? '$0.08';
    const rs = buildResourceServer();

    return paymentMiddleware(
        {
            [`POST /mcp/tools/${toolName}`]: {
                accepts: [
                    {
                        scheme: 'exact',
                        price,
                        network: X402_NETWORK,
                        payTo: AIVIS_WALLET,
                    },
                ],
                description: `AiVIS Cite Ledger — ${toolName}`,
                mimeType: 'application/json',
            },
        },
        rs,
    );
}

export default buildX402Middleware;

