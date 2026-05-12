import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPoolQuery = vi.fn();

vi.mock('../services/postgresql.js', () => ({
  getPool: () => ({ query: mockPoolQuery }),
}));

import { recordPaymentMutation } from '../services/paymentStateLedger.js';

describe('paymentStateLedger', () => {
  beforeEach(() => {
    mockPoolQuery.mockReset();
  });

  it('records a payment mutation with serialized metadata', async () => {
    await recordPaymentMutation(undefined, {
      userId: 'user_1',
      mutationType: 'checkout_session_recorded',
      source: 'checkout',
      paymentId: 'pay_1',
      stripeSessionId: 'cs_test_123',
      stripeSubscriptionId: 'sub_1',
      previousStatus: 'draft',
      newStatus: 'pending',
      previousTier: 'observer',
      newTier: 'starter',
      metadata: { amountCents: 9900, currency: 'usd' },
    });

    expect(mockPoolQuery).toHaveBeenCalledTimes(1);
    expect(mockPoolQuery.mock.calls[0][0]).toContain('INSERT INTO payment_state_mutations');
    expect(mockPoolQuery.mock.calls[0][1]).toEqual([
      'user_1',
      'pay_1',
      'checkout_session_recorded',
      'checkout',
      'cs_test_123',
      'sub_1',
      'draft',
      'pending',
      'observer',
      'starter',
      JSON.stringify({ amountCents: 9900, currency: 'usd' }),
    ]);
  });
});