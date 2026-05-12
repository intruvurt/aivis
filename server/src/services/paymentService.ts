import { getPool } from './postgresql.js';
import { recordPaymentMutation } from './paymentStateLedger.js';

interface PaymentMutationClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }>;
}

interface CreatePaymentInput {
  userId: string;
  tier: string;
  method?: string;
  status?: string;
  stripeSessionId?: string;
  stripePriceId?: string;
  amountCents?: number;
  metadata?: Record<string, unknown>;
}

interface UpdatePaymentInput {
  status?: string;
  stripe_customer_id?: string;
  stripe_subscription_id?: string;
  subscription_status?: string;
  current_period_end?: Date;
}

class PaymentServiceImpl {
  async create(input: CreatePaymentInput, client?: PaymentMutationClient) {
    const db = client ?? getPool();
    const result = await db.query(
      `INSERT INTO payments (
        user_id, tier, method, status, stripe_session_id, stripe_price_id, amount_cents, metadata
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *`,
      [
        input.userId,
        input.tier,
        input.method ?? 'stripe',
        input.status ?? 'pending',
        input.stripeSessionId ?? null,
        input.stripePriceId ?? null,
        input.amountCents ?? null,
        input.metadata ? JSON.stringify(input.metadata) : null,
      ]
    );

    const payment = result.rows[0];
    if (payment?.user_id) {
      await recordPaymentMutation(db, {
        userId: payment.user_id,
        paymentId: payment.id ?? null,
        mutationType: 'payment_service_created',
        source: 'service',
        stripeSessionId: payment.stripe_session_id ?? null,
        newStatus: payment.status ?? null,
        newTier: payment.tier ?? null,
        metadata: {
          stripePriceId: payment.stripe_price_id ?? null,
          amountCents: payment.amount_cents ?? null,
        },
      });
    }

    return result.rows[0];
  }

  async updateBySessionId(sessionId: string, updates: UpdatePaymentInput, client?: PaymentMutationClient) {
    const db = client ?? getPool();
    const previousPayment = await db.query(
      `SELECT id, user_id, status, tier, stripe_customer_id, stripe_subscription_id FROM payments WHERE stripe_session_id = $1 LIMIT 1`,
      [sessionId],
    );
    const setClauses: string[] = ['updated_at = NOW()'];
    const values: unknown[] = [];
    let i = 1;

    if (updates.status !== undefined) {
      setClauses.push(`status = $${i++}`);
      values.push(updates.status);
    }
    if (updates.stripe_customer_id !== undefined) {
      setClauses.push(`stripe_customer_id = $${i++}`);
      values.push(updates.stripe_customer_id);
    }
    if (updates.stripe_subscription_id !== undefined) {
      setClauses.push(`stripe_subscription_id = $${i++}`);
      values.push(updates.stripe_subscription_id);
    }
    if (updates.subscription_status !== undefined) {
      setClauses.push(`subscription_status = $${i++}`);
      values.push(updates.subscription_status);
    }
    if (updates.current_period_end !== undefined) {
      setClauses.push(`current_period_end = $${i++}`);
      values.push(updates.current_period_end);
    }

    values.push(sessionId);
    await db.query(
      `UPDATE payments SET ${setClauses.join(', ')} WHERE stripe_session_id = $${i}`,
      values
    );

    const current = previousPayment.rows[0];
    if (current?.user_id) {
      await recordPaymentMutation(db, {
        userId: current.user_id,
        paymentId: current.id ?? null,
        mutationType: 'payment_service_session_updated',
        source: 'service',
        stripeSessionId: sessionId,
        stripeSubscriptionId: updates.stripe_subscription_id ?? current.stripe_subscription_id ?? null,
        previousStatus: current.status ?? null,
        newStatus: updates.status ?? current.status ?? null,
        previousTier: current.tier ?? null,
        newTier: current.tier ?? null,
        metadata: {
          stripe_customer_id: updates.stripe_customer_id ?? current.stripe_customer_id ?? null,
          subscription_status: updates.subscription_status ?? null,
          current_period_end: updates.current_period_end ? updates.current_period_end.toISOString() : null,
        },
      });
    }
  }

  async updateBySubscriptionId(subscriptionId: string, updates: UpdatePaymentInput, client?: PaymentMutationClient) {
    const db = client ?? getPool();
    const previousPayment = await db.query(
      `SELECT id, user_id, status, tier, stripe_customer_id FROM payments WHERE stripe_subscription_id = $1 LIMIT 1`,
      [subscriptionId],
    );
    const setClauses: string[] = ['updated_at = NOW()'];
    const values: unknown[] = [];
    let i = 1;

    if (updates.subscription_status !== undefined) {
      setClauses.push(`subscription_status = $${i++}`);
      values.push(updates.subscription_status);
    }
    if (updates.current_period_end !== undefined) {
      setClauses.push(`current_period_end = $${i++}`);
      values.push(updates.current_period_end);
    }
    if (updates.stripe_customer_id !== undefined) {
      setClauses.push(`stripe_customer_id = $${i++}`);
      values.push(updates.stripe_customer_id);
    }

    values.push(subscriptionId);
    await db.query(
      `UPDATE payments SET ${setClauses.join(', ')} WHERE stripe_subscription_id = $${i}`,
      values
    );

    const current = previousPayment.rows[0];
    if (current?.user_id) {
      await recordPaymentMutation(db, {
        userId: current.user_id,
        paymentId: current.id ?? null,
        mutationType: 'payment_service_subscription_updated',
        source: 'service',
        stripeSubscriptionId: subscriptionId,
        previousStatus: current.status ?? null,
        newStatus: updates.subscription_status ?? current.status ?? null,
        previousTier: current.tier ?? null,
        newTier: current.tier ?? null,
        metadata: {
          stripe_customer_id: updates.stripe_customer_id ?? current.stripe_customer_id ?? null,
          current_period_end: updates.current_period_end ? updates.current_period_end.toISOString() : null,
        },
      });
    }
  }

  async findWithCustomerId(userId: string) {
    const db = getPool();
    const result = await db.query(
      `SELECT stripe_customer_id FROM payments
       WHERE user_id = $1 AND stripe_customer_id IS NOT NULL
       ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );
    return result.rows[0] ?? null;
  }
}

export const PaymentService = new PaymentServiceImpl();
