import { describe, it, expect } from 'vitest';

type CanonicalTier = 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix';

const TEST_TIER_LIMITS: Record<CanonicalTier, { scansPerMonth: number; dailyAiTokenLimit: number }> = {
    observer: { scansPerMonth: 3, dailyAiTokenLimit: 1500 },
    starter: { scansPerMonth: 15, dailyAiTokenLimit: 4000 },
    alignment: { scansPerMonth: 60, dailyAiTokenLimit: 12000 },
    signal: { scansPerMonth: 200, dailyAiTokenLimit: 30000 },
    agency: { scansPerMonth: 1000, dailyAiTokenLimit: 120000 },
    scorefix: { scansPerMonth: 200, dailyAiTokenLimit: 30000 },
};

const TIER_ORDER: CanonicalTier[] = ['observer', 'starter', 'alignment', 'signal', 'agency', 'scorefix'];

function meetsMinimumTierContract(currentTier: CanonicalTier, minimumTier: CanonicalTier): boolean {
    return TIER_ORDER.indexOf(currentTier) >= TIER_ORDER.indexOf(minimumTier);
}

function canScanByContract(tier: CanonicalTier, scansThisMonth: number): boolean {
    const limit = TEST_TIER_LIMITS[tier].scansPerMonth;
    return scansThisMonth < limit;
}

function canVerifyCitationLevelByContract(level: 1 | 2 | 3 | 4, tier: CanonicalTier): boolean {
    // Contract: all citation verification levels are alignment+.
    return meetsMinimumTierContract(tier, 'alignment');
}

describe('Tier Gating Contract', () => {
    it('observer tier should have lower scan capacity and block alignment-gated citation checks', () => {
        const observerScanLimit = TEST_TIER_LIMITS.observer.scansPerMonth;
        const signalScanLimit = TEST_TIER_LIMITS.signal.scansPerMonth;

        expect(observerScanLimit).toBeGreaterThan(0);
        expect(signalScanLimit).toBeGreaterThan(observerScanLimit);

        const observerCitationGate = canVerifyCitationLevelByContract(4, 'observer');
        expect(observerCitationGate).toBe(false);

        const observerAtLimit = canScanByContract('observer', observerScanLimit);
        expect(observerAtLimit).toBe(false);
    });

    it('signal tier should pass alignment-gated citation checks and have higher AI allowance', () => {
        const signalScanLimit = TEST_TIER_LIMITS.signal.scansPerMonth;
        const signalCanScan = canScanByContract('signal', Math.max(0, signalScanLimit - 1));
        expect(signalCanScan).toBe(true);

        const signalCitationGate = canVerifyCitationLevelByContract(4, 'signal');
        expect(signalCitationGate).toBe(true);

        expect(TEST_TIER_LIMITS.signal.dailyAiTokenLimit).toBeGreaterThan(TEST_TIER_LIMITS.starter.dailyAiTokenLimit);
    });
});
