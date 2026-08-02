import { describe, expect, it } from 'vitest';
import { CANONICAL_BILLING_PLANS } from '../../../shared/types/plans.js';

describe('evidence credit billing alignment', () => {
    it('keeps evidence credit limits aligned with audit limits for every paid tier', () => {
        const paidTiers = ['starter', 'alignment', 'signal', 'agency', 'scorefix'] as const;

        for (const tier of paidTiers) {
            const plan = CANONICAL_BILLING_PLANS[tier];
            expect(plan.auditLimit).toBe(plan.evidenceCreditLimit);
        }
    });
});
