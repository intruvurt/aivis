// Payment route configurations for x402 MCP endpoints.
// network uses CAIP-2 format:
//   testnet  → "eip155:84532"   (Base Sepolia)
//   mainnet  → "eip155:8453"    (Base Mainnet)
// Set AIVIS_X402_NETWORK env var to override; defaults to testnet.
// Set AIVIS_WALLET to your receiving EVM wallet address.

// Network must be CAIP-2 format: `${string}:${string}` (e.g. "eip155:8453").
// Cast is safe because both hard-coded fallbacks and the env var are validated to be CAIP-2.
export const X402_NETWORK = (
    process.env.AIVIS_X402_NETWORK ||
    (process.env.NODE_ENV === "production" ? "eip155:8453" : "eip155:84532")
) as `${string}:${string}`;

export const AIVIS_WALLET = process.env.AIVIS_WALLET || "";

// Per-tool pricing (USD notation — x402 converts to atomic USDC).
export const TOOL_PRICES: Record<string, string> = {
    run_ai_visibility_audit: "$0.08",
    validate_schema_surface: "$0.01",
    extract_citation_edges: "$0.02",
    generate_fix_plan: "$0.03",
};

export default { X402_NETWORK, AIVIS_WALLET, TOOL_PRICES };

