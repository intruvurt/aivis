// PRICING is defined in shared/types/index.ts (the canonical source of truth).
// This file no longer exports a stale PRICING object.
// Server consumers get the correct PRICING via @aivis/shared-types/server → types/index.ts.

export * from './types/plans.js';
export { default } from './types/plans.js';

export function getPlanPrice(tier: string): number | null {
    return null;
}
