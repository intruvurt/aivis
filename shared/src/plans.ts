// PRICING is defined in shared/types/index.ts (the canonical source of truth).
// This file no longer exports a stale PRICING object.
// Server consumers get the correct PRICING via @aivis/shared-types/server → types/index.ts.

export function getPlanPrice(tier: string): number | null {
    return null;
}

export default {};
