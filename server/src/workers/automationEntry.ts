/**
 * Automation-worker entry point.
 *
 * Boots the full server entrypoint with WORKER_ROLE=automation so that:
 *   - Express HTTP is still bound (Railway health-check compatible)
 *   - Only automation loops start (rescan, competitor autopilot, citation
 *     revalidation, self-healing, deploy-verification, agency scheduler)
 *   - Queue consumers and HTTP API routes are inactive
 *
 * Does NOT start:
 *   - MCP / x402 routes  (ENABLE_MCP defaults to false for workers)
 *   - Auth middleware beyond session validation
 *   - Payment keys
 *
 * This shim exists so Railway can use a separate startCommand that never
 * touches the web/payment surface, even though the automation logic is
 * co-located in server.ts for now.  When automation loops are extracted
 * to a standalone module this file becomes the sole entry point.
 */

// Force role before bootstrapEnv so server.ts reads the correct value.
process.env.WORKER_ROLE = 'automation';
process.env.RUN_BACKGROUND_LOOPS = 'true';
// Ensure x402/MCP payment surface does not boot in this container.
// X402_ENABLED is the sole authoritative switch; ENABLE_X402 is a legacy alias
// that is ignored by the middleware but logged at boot for migration visibility.
process.env.ENABLE_MCP = process.env.ENABLE_MCP ?? 'false';
process.env.ENABLE_X402 = process.env.ENABLE_X402 ?? 'false';
if (process.env.ENABLE_X402 !== 'false' && process.env.ENABLE_X402 !== 'true') {
    console.warn(
        `[startup] ENABLE_X402 set to "${process.env.ENABLE_X402}"; only X402_ENABLED controls the x402 middleware.`,
    );
}

// Delegate to the main server startup which gates on WORKER_ROLE.
await import('../server.js');
