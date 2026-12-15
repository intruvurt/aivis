// x402 payment middleware using the official @x402/express SDK.
// Exports a factory that builds a pre-configured paymentMiddleware for a
// single route entry so the caller can apply it to any Express router.

import { paymentMiddleware, x402ResourceServer } from '@x402/express';
import { ExactEvmScheme } from '@x402/evm/exact/server';
import { HTTPFacilitatorClient } from '@x402/core/server';
import { buildFacilitatorConfig } from '../lib/x402FacilitatorAuth.js';
import { isX402SettlementReady } from './x402PaymentGate.js';
import {
    X402_NETWORK,
    AIVIS_WALLET,
    TOOL_PRICES,
    X402_FACILITATOR_URL,
    X402_SCHEME,
    validateX402ConfigOrThrow,
} from '../mcp/paymentConfig.js';
import type { NextFunction, Request, RequestHandler, Response, Router } from 'express';

function isTruthy(value: unknown): boolean {
    return ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase());
}

function buildResourceServer() {
    // Validate config early to avoid registering a scheme against an incompatible network.
    validateX402ConfigOrThrow();
    const facilitatorClient = new HTTPFacilitatorClient(buildFacilitatorConfig(X402_FACILITATOR_URL));
    // Register may throw if the remote facilitator does not advertise support
    // for the requested scheme/network combination. Wrap in try/catch so a
    // misconfiguration does not crash the whole process — instead we surface
    // a clear error and let routes degrade gracefully.
    try {
        const registration = new x402ResourceServer(facilitatorClient).register(
            X402_NETWORK,
            new ExactEvmScheme(),
        );

        // Some SDK implementations return a Promise from `register()` and may
        // emit asynchronous rejections later. Attach a catch handler so those
        // rejections do not become unhandled and crash the process. We still
        // surface the error synchronously when possible; this handler is a
        // safety net for async failures.
        if (registration && typeof (registration as any).then === 'function') {
            (registration as any).catch((err: any) => {
                console.error('[x402] Resource server registration failed (async):', err?.message || err);
            });
        }

        return registration;
    } catch (err: any) {
        console.error('[x402] Resource server registration failed:', err?.message || err);
        console.error('[x402] Facilitator URL:', X402_FACILITATOR_URL, 'Requested network:', X402_NETWORK, 'Scheme:', X402_SCHEME);
        // Re-throw to allow callers to decide how to handle, but keep the
        // error trace informative.
        throw err;
    }
}

/**
 * Returns an Express paymentMiddleware for a given tool name + price key.
 * The middleware returns HTTP 402 when no valid payment is present and
 * forwards the request when payment is verified by the facilitator.
 */
export function buildX402Middleware(toolName: keyof typeof TOOL_PRICES) {
    const price = TOOL_PRICES[toolName] ?? '$0.08';
    let cachedHandler: RequestHandler | null = null;
    let initPromise: Promise<RequestHandler> | null = null;

    async function resolveHandler(): Promise<RequestHandler> {
        if (cachedHandler) return cachedHandler;
        if (initPromise) return initPromise;

        initPromise = (async () => {
            if (!isTruthy(process.env.X402_ENABLED) || !isX402SettlementReady()) {
                // Also covers X402_ENABLED with no CDP API keys: the facilitator
                // would 401 every call, so answer clearly instead.
                return function _x402Disabled(_req: Request, res: Response) {
                    res.status(503).json({
                        error: 'payment_gate_disabled',
                        message: 'Pay-per-call (x402) is not available right now. Use an AiVIS account or API key with the MCP server at /api/mcp.',
                    });
                };
            }

            if (!AIVIS_WALLET) {
                return function _x402MissingWallet(_req: Request, res: Response) {
                    res.status(503).json({ error: 'payment_gate_unavailable', message: 'Payment wallet not configured' });
                };
            }

            try {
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
            } catch (err: any) {
                console.error('[x402] buildX402Middleware fallback due to init error:', err?.message || err);
                return function _x402Fallback(_req: Request, res: Response) {
                    res.status(503).json({ error: 'payment_gate_unavailable', message: 'Payment facilitator unavailable or misconfigured' });
                };
            }
        })()
            .then((handler) => {
                cachedHandler = handler;
                return handler;
            })
            .finally(() => {
                initPromise = null;
            });

        return initPromise;
    }

    return async function x402LazyMiddleware(req: Request, res: Response, next: NextFunction) {
        try {
            const handler = await resolveHandler();
            return handler(req, res, next);
        } catch (err: any) {
            console.error('[x402] lazy middleware execution failed:', err?.message || err);
            return res.status(503).json({ error: 'payment_gate_unavailable', message: 'Payment facilitator unavailable or misconfigured' });
        }
    };
}

export default buildX402Middleware;

