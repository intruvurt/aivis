export const CANONICAL_TIERS = [
    'observer',
    'starter',
    'alignment',
    'signal',
    'agency',
    'scorefix',
] as const;

export type CanonicalTier = (typeof CANONICAL_TIERS)[number];

export const TIER_LIMITS: Record<CanonicalTier, { scansPerMonth: number }> = {
    observer: { scansPerMonth: 3 },
    starter: { scansPerMonth: 15 },
    alignment: { scansPerMonth: 60 },
    signal: { scansPerMonth: 200 },
    agency: { scansPerMonth: 1000 },
    scorefix: { scansPerMonth: 250 },
};

export function uiTierFromCanonical(tier: string): CanonicalTier | 'unknown' {
    if ((CANONICAL_TIERS as readonly string[]).includes(tier)) return tier as CanonicalTier;
    return 'unknown';
}

// Human-readable display names for UI
export const UI_DISPLAY_NAMES: Readonly<Record<CanonicalTier, string>> = {
    observer: 'Observer (Free)',
    starter: 'Starter',
    alignment: 'Alignment (Core)',
    signal: 'Signal (Pro)',
    agency: 'Agency (VaaS)',
    scorefix: 'Score Fix',
};

// Short positioning text used in UI contexts
export const TIER_POSITIONING: Readonly<Record<CanonicalTier, string>> = {
    observer: 'free citation probe , see whether AI systems can parse and cite your page; immutable ledger record included',
    starter: 'full citation audit , complete evidence scan with prioritized fix actions tied to ledger gaps',
    alignment: 'structured citation engineering , turn evidence failures into citation-ready pages with step-by-step ledger-backed fixes',
    signal: 'triple-verified citation truth , triple-check consensus across 3 AI models with peer validation and score reconciliation',
    agency: 'multi-client citation operations , bulk evidence scanning, org-level citation registries, white-label ledger reports',
    scorefix: 'continuous citation repair , automated ledger monitoring, citation decay detection, and GitHub PR remediation tied to real evidence gaps',
};

// Audience descriptors for UI
export const TIER_AUDIENCE: Readonly<Record<CanonicalTier, string>> = {
    observer: 'curious builders • founders testing the mirror • free forever',
    starter: 'solo founders • side-project owners • early-stage builders who need fixes not just scores',
    alignment: 'solo builders • early founders • no-code creators • production ready audits',
    signal: 'agencies • studios • internal teams • triple-verified citation truth',
    agency: 'digital agencies • VaaS operators • consultancies managing multi-client AI visibility',
    scorefix: 'teams that cannot afford citation decay • CI/CD integration • always-on ledger repair',
};

export const TRIAL_LIMIT_MODIFIER = 0.5;

export function getTierDisplayName(tier: string): string {
    const ui = uiTierFromCanonical(tier as string) as CanonicalTier | 'unknown';
    if (ui === 'unknown') return UI_DISPLAY_NAMES.observer;
    return UI_DISPLAY_NAMES[ui];
}

export function getTierPositioning(tier: CanonicalTier): string {
    return TIER_POSITIONING[tier];
}

export function getTierAudience(tier: CanonicalTier): string {
    return TIER_AUDIENCE[tier];
}

export default {
    CANONICAL_TIERS,
    TIER_LIMITS,
    uiTierFromCanonical,
};
