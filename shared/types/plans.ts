// Minimal plans/type exports required by shared/types/index.ts and the client build.
// This file intentionally avoids exporting the `Plan` or `CanonicalTier` symbols
// to prevent duplicate export collisions with other modules (e.g. `entitlements`).
// Use `PlanRecord` here for client-side representations.

export interface PlanRecord {
    id: string;
    name: string;
    tier: string; // kept as string to avoid tightening to a duplicate CanonicalTier type
    monthlyLimit?: number;
    description?: string;
}

export const DEFAULT_PLANS: PlanRecord[] = [
    { id: 'observer', name: 'Observer (Free)', tier: 'observer', monthlyLimit: 3 },
    { id: 'starter', name: 'Starter', tier: 'starter', monthlyLimit: 15 },
    { id: 'alignment', name: 'Alignment', tier: 'alignment', monthlyLimit: 60 },
    { id: 'signal', name: 'Signal', tier: 'signal', monthlyLimit: 200 },
    { id: 'agency', name: 'Agency', tier: 'agency', monthlyLimit: 1000 },
    { id: 'scorefix', name: 'Scorefix', tier: 'scorefix', monthlyLimit: 250 },
];

export function planById(id: string): PlanRecord | undefined {
    return DEFAULT_PLANS.find((p) => p.id === id);
}

export function isValidTier(t: string): boolean {
    return ['observer', 'starter', 'alignment', 'signal', 'agency', 'scorefix'].includes(t);
}
