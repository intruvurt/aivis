import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPoolQuery = vi.fn();

vi.mock('../services/postgresql.js', () => ({
  getPool: () => ({ query: mockPoolQuery }),
}));

import {
  completeStripeWebhookEvent,
  failStripeWebhookEvent,
  reserveStripeWebhookEvent,
} from '../services/stripeWebhookLedger.js';

function createClient(responses: Array<{ rows: any[] }>) {
  return {
    query: vi.fn(async () => responses.shift() ?? { rows: [] }),
  };
}

describe('stripeWebhookLedger', () => {
  beforeEach(() => {
    mockPoolQuery.mockReset();
    vi.clearAllMocks();
  });

  it('claims a new webhook event exactly once', async () => {
    const client = createClient([{ rows: [{ id: 'evt_1' }] }]);

    const result = await reserveStripeWebhookEvent(client, {
      id: 'evt_1',
      type: 'customer.subscription.updated',
      livemode: true,
      data: { object: { customer: 'cus_1', subscription: 'sub_1' } },
    });

    expect(result.duplicate).toBe(false);
    expect(result.status).toBe('claimed');
    expect(client.query).toHaveBeenCalledTimes(1);
  });

  it('treats a completed event as a duplicate', async () => {
    const client = createClient([
      { rows: [] },
      {
        rows: [
          {
            id: 'evt_2',
            processing_status: 'completed',
            processed_at: new Date().toISOString(),
            error: null,
            error_reason: null,
          },
        ],
      },
    ]);

    const result = await reserveStripeWebhookEvent(client, {
      id: 'evt_2',
      type: 'customer.subscription.updated',
      livemode: false,
      data: { object: { customer: 'cus_2', subscription: 'sub_2' } },
    });

    expect(result.duplicate).toBe(true);
    expect(result.status).toBe('completed');
    expect(client.query).toHaveBeenCalledTimes(2);
  });

  it('reclaims a failed event for retry', async () => {
    const client = createClient([
      { rows: [] },
      {
        rows: [
          {
            id: 'evt_3',
            processing_status: 'failed',
            processed_at: null,
            error: 'previous failure',
            error_reason: 'previous failure',
          },
        ],
      },
      { rows: [] },
    ]);

    const result = await reserveStripeWebhookEvent(client, {
      id: 'evt_3',
      type: 'customer.subscription.updated',
      livemode: false,
      data: { object: { customer: 'cus_3', subscription: 'sub_3' } },
    });

    expect(result.duplicate).toBe(false);
    expect(result.status).toBe('retry');
    expect(client.query).toHaveBeenCalledTimes(3);
  });

  it('marks a webhook event complete and records processing time', async () => {
    const client = createClient([{ rows: [] }]);

    await completeStripeWebhookEvent(client, 'evt_4', 123.4);

    expect(client.query).toHaveBeenCalledTimes(1);
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining("processing_status = 'completed'"),
      ['evt_4', 123],
    );
  });

  it('persists a failed webhook event for later retry', async () => {
    mockPoolQuery.mockResolvedValueOnce({ rows: [] });

    await failStripeWebhookEvent(
      'evt_5',
      'customer.subscription.updated',
      { id: 'evt_5' },
      'boom',
      true,
      'cus_5',
      'sub_5',
    );

    expect(mockPoolQuery).toHaveBeenCalledTimes(1);
    expect(mockPoolQuery.mock.calls[0][0]).toContain("processing_status = 'failed'");
  });
});