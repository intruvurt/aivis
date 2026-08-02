// Centralized x402 / payment configuration for the MCP layer.
// This file is the single source of truth for network, scheme, facilitator
// and wallet settings so all x402-related code paths behave consistently.

// Network must be CAIP-2 format: `${namespace}:${chainId}` (e.g. "eip155:8453" or "solana:...").
export const X402_NETWORK = (
    process.env.AIVIS_X402_NETWORK || process.env.X402_NETWORK || (process.env.NODE_ENV === 'production' ? 'eip155:8453' : 'eip155:84532')
) as `${string}:${string}`;

export const X402_SCHEME = (process.env.X402_SCHEME || 'exact').trim();

export const X402_FACILITATOR_URL = (
    process.env.X402_FACILITATOR_URL || 'https://api.cdp.coinbase.com/platform/v2/x402'
).trim();

export const AIVIS_WALLET = (process.env.AIVIS_WALLET || '').trim();

// Per-tool pricing (USD notation — x402 converts to atomic USDC).
export const TOOL_PRICES: Record<string, string> = {
    run_ai_visibility_audit: '$0.08',
    validate_schema_surface: '$0.01',
    extract_citation_edges: '$0.02',
    generate_fix_plan: '$0.03',
};

// Helpers
export function isEvmNetwork(n: string): boolean {
    return /^eip155:\d+/i.test(String(n));
}

export function isTestnetNetwork(n: string): boolean {
    const network = String(n || '').trim().toLowerCase();
    if (!network) return false;

    // Commonly used test/dev network ids across EVM and Solana CAIP notations.
    const explicitTestnets = new Set([
        'eip155:84532', // Base Sepolia
        'eip155:11155111', // Ethereum Sepolia
        'eip155:421614', // Arbitrum Sepolia
        'eip155:43113', // Avalanche Fuji
        'eip155:80002', // Polygon Amoy
        'solana:devnet',
        'solana:testnet',
    ]);

    if (explicitTestnets.has(network)) return true;
    if (network.includes('testnet') || network.includes('devnet') || network.includes('sepolia')) {
        return true;
    }
    return false;
}

export function isMainnetNetwork(n: string): boolean {
    const network = String(n || '').trim().toLowerCase();
    if (!network) return false;
    return !isTestnetNetwork(network);
}

export function validateX402ConfigOrThrow(): void {
    // If caller intends to use the EVM Exact scheme, ensure the configured
    // network is an EVM network. This prevents mixing ExactEvmScheme() with
    // a Solana CAIP value which would produce confusing runtime errors.
    if (X402_SCHEME.toLowerCase() === 'exact' && !isEvmNetwork(X402_NETWORK)) {
        throw new Error(`x402 configuration mismatch: EVM 'exact' scheme cannot be used with network='${X402_NETWORK}'`);
    }

    // Optional operator guard: keep x402 on testnet unless explicitly overridden.
    const enforceTestnetOnly = /^(1|true|yes|on)$/i.test(String(process.env.X402_ENFORCE_TESTNET_ONLY || '').trim());
    if (enforceTestnetOnly && isMainnetNetwork(X402_NETWORK)) {
        throw new Error(
            `x402 testnet guard violation: X402_NETWORK='${X402_NETWORK}' appears to be mainnet while X402_ENFORCE_TESTNET_ONLY is enabled`,
        );
    }
}

export default { X402_NETWORK, X402_SCHEME, X402_FACILITATOR_URL, AIVIS_WALLET, TOOL_PRICES };

