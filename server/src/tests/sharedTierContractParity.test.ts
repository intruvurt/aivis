import { describe, expect, it } from 'vitest';

import {
    PRICING as canonicalPricing,
    TIER_LIMITS as canonicalTierLimits,
    type CanonicalTier,
} from '@aivis/shared-types/server';

import {
    PRICING as clientPricing,
    TIER_LIMITS as clientTierLimits,
} from '../../../shared/types/client/index.ts';

const TIERS: CanonicalTier[] = ['observer', 'starter', 'alignment', 'signal', 'agency', 'scorefix'];

describe('shared contract parity (canonical vs client-safe bundle)', () => {
    it('keeps PRICING contract aligned for all tiers', () => {
        for (const tier of TIERS) {
            expect(clientPricing[tier]).toEqual(canonicalPricing[tier]);
        }
    });

    it('keeps TIER_LIMITS contract aligned for all tiers', () => {
        for (const tier of TIERS) {
            expect(clientTierLimits[tier]).toEqual(canonicalTierLimits[tier]);
        }
    });
});
