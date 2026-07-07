// Minimal plans/type exports required by shared/types/index.ts and the client build.
// This file intentionally avoids exporting the `Plan` or `CanonicalTier` symbols
// to prevent duplicate export collisions with other modules (e.g. `entitlements`).
// Use `PlanRecord` here for client-side representations.
export const DEFAULT_PLANS = [
    { id: 'observer', name: 'Observer (Free)', tier: 'observer', monthlyLimit: 3 },
    { id: 'starter', name: 'Starter', tier: 'starter', monthlyLimit: 15 },
    { id: 'alignment', name: 'Alignment', tier: 'alignment', monthlyLimit: 60 },
    { id: 'signal', name: 'Signal', tier: 'signal', monthlyLimit: 200 },
    { id: 'agency', name: 'Agency', tier: 'agency', monthlyLimit: 1000 },
    { id: 'scorefix', name: 'Scorefix', tier: 'scorefix', monthlyLimit: 250 },
];
export function planById(id) {
    return DEFAULT_PLANS.find((p) => p.id === id);
}
export function isValidTier(t) {
    return ['observer', 'starter', 'alignment', 'signal', 'agency', 'scorefix'].includes(t);
}
