// PRICING is defined in shared/types/index.ts (the canonical source of truth).
// This file no longer exports a stale PRICING object.
// Server consumers get the correct PRICING via @aivis/shared-types/server → types/index.ts.

export function getPlanPrice(tier: string): number | null {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p: any = (globalThis as any).__AIVIS_PRICING__?.[tier];
    return p ? p.price ?? p.billing?.monthly ?? null : null;
}

export default {};
