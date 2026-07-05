// Minimal plans/type exports required by shared/types/index.ts and the client build.
// This file provides the canonical plan identifiers and a small Plan interface
// used across the app. Expand as needed when more fields are required.

export type CanonicalTier = 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix';

export interface Plan {
    id: string;
    name: string;
    tier: CanonicalTier;
    monthlyLimit?: number;
    description?: string;
}

export const DEFAULT_PLANS: Plan[] = [
    { id: 'observer', name: 'Observer (Free)', tier: 'observer', monthlyLimit: 3 },
    { id: 'starter', name: 'Starter', tier: 'starter', monthlyLimit: 15 },
    { id: 'alignment', name: 'Alignment', tier: 'alignment', monthlyLimit: 60 },
    { id: 'signal', name: 'Signal', tier: 'signal', monthlyLimit: 200 },
    { id: 'agency', name: 'Agency', tier: 'agency', monthlyLimit: 1000 },
    { id: 'scorefix', name: 'Scorefix', tier: 'scorefix', monthlyLimit: 250 },
];

export function planById(id: string): Plan | undefined {
    return DEFAULT_PLANS.find((p) => p.id === id);
}

export function isValidTier(t: string): t is CanonicalTier {
    return ['observer', 'starter', 'alignment', 'signal', 'agency', 'scorefix'].includes(t);
}
