import { describe, expect, it } from 'vitest';
import { CANONICAL_BILLING_PLANS, getPlanPriceId } from '@aivis/shared-types/server';
import { STRIPE_PRICING, getTierFromPriceId } from '../config/stripeConfig.js';

const SUBSCRIPTION_TIERS = ['starter', 'alignment', 'signal', 'agency'] as const;
const ONETIME_TIERS = ['scorefix'] as const;

describe('stripe plan parity with canonical billing plans', () => {
    it('maps every canonical subscription price ID back to its plan key', () => {
        for (const tier of SUBSCRIPTION_TIERS) {
            const monthly = getPlanPriceId(tier, 'monthly');
            const yearly = getPlanPriceId(tier, 'yearly');

            if (monthly) {
                expect(getTierFromPriceId(monthly)).toBe(tier);
            }
            if (yearly) {
                expect(getTierFromPriceId(yearly)).toBe(tier);
            }
        }
    });

    it('maps canonical one-time price IDs back to scorefix', () => {
        for (const tier of ONETIME_TIERS) {
            const oneTime = getPlanPriceId(tier, 'one_time');
            if (oneTime) {
                expect(getTierFromPriceId(oneTime)).toBe(tier);
            }
        }
    });

    it('keeps stripe config price IDs aligned with canonical plan IDs when present', () => {
        for (const tier of SUBSCRIPTION_TIERS) {
            const canonicalMonthly = CANONICAL_BILLING_PLANS[tier].priceMonthly ?? null;
            const canonicalYearly = CANONICAL_BILLING_PLANS[tier].priceYearly ?? null;
            const stripeMonthly = (STRIPE_PRICING as any)[tier]?.priceId ?? null;
            const stripeYearly = (STRIPE_PRICING as any)[tier]?.yearlyPriceId ?? null;

            expect(stripeMonthly).toBe(canonicalMonthly);
            expect(stripeYearly).toBe(canonicalYearly);
        }

        const canonicalOneTime = CANONICAL_BILLING_PLANS.scorefix.priceOneTime ?? null;
        const stripeOneTime = (STRIPE_PRICING as any).scorefix?.priceId ?? null;
        expect(stripeOneTime).toBe(canonicalOneTime);
    });
});
