import { getPool } from './postgresql.js';

export interface PaymentStateLedgerClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }>;
}

export async function recordPaymentMutation(
  client: PaymentStateLedgerClient | undefined,
  input: {
    userId: string;
    mutationType: string;
    source: string;
    paymentId?: string | null;
    stripeSessionId?: string | null;
    stripeSubscriptionId?: string | null;
    previousStatus?: string | null;
    newStatus?: string | null;
    previousTier?: string | null;
    newTier?: string | null;
    metadata?: Record<string, unknown> | null;
  },
): Promise<void> {
  const db = client ?? getPool();

  await db.query(
    `INSERT INTO payment_state_mutations (
       user_id, payment_id, mutation_type, source, stripe_session_id,
       stripe_subscription_id, previous_status, new_status, previous_tier,
       new_tier, metadata
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      input.userId,
      input.paymentId ?? null,
      input.mutationType,
      input.source,
      input.stripeSessionId ?? null,
      input.stripeSubscriptionId ?? null,
      input.previousStatus ?? null,
      input.newStatus ?? null,
      input.previousTier ?? null,
      input.newTier ?? null,
      input.metadata ? JSON.stringify(input.metadata) : null,
    ],
  );
}