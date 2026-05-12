import { getPool } from './postgresql.js';

export interface StripeWebhookLedgerClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }>;
}

export interface StripeWebhookReservation {
  duplicate: boolean;
  eventRowId: string;
  status: 'claimed' | 'retry' | 'completed';
}

type StripeEventLike = {
  id: string;
  type: string;
  livemode?: boolean;
  data?: {
    object?: any;
  };
};

function getEventPayload(event: StripeEventLike): string {
  return JSON.stringify(event || {});
}

function getCustomerId(event: StripeEventLike): string | null {
  return typeof event?.data?.object?.customer === 'string' ? event.data.object.customer : null;
}

function getSubscriptionId(event: StripeEventLike): string | null {
  return typeof event?.data?.object?.subscription === 'string' ? event.data.object.subscription : null;
}

export async function reserveStripeWebhookEvent(
  client: StripeWebhookLedgerClient,
  event: StripeEventLike,
): Promise<StripeWebhookReservation> {
  const eventId = String(event?.id || '');
  const eventType = String(event?.type || 'unknown');
  const payload = getEventPayload(event);
  const livemode = event?.livemode === true;
  const customerId = getCustomerId(event);
  const subscriptionId = getSubscriptionId(event);

  const insertResult = await client.query(
    `INSERT INTO stripe_events (
       id, type, payload, livemode, received_at, processing_status,
       processed_at, error, error_reason, signature_verified,
       customer_id, subscription_id, idempotency_key
     )
     VALUES ($1, $2, $3, $4, NOW(), 'processing', NULL, NULL, NULL, TRUE, $5, $6, $1)
     ON CONFLICT (id) DO NOTHING
     RETURNING id`,
    [eventId, eventType, payload, livemode, customerId, subscriptionId],
  );

  if (insertResult.rows.length > 0) {
    return { duplicate: false, eventRowId: eventId, status: 'claimed' };
  }

  const existingResult = await client.query(
    `SELECT id, processing_status, processed_at, error, error_reason
     FROM stripe_events
     WHERE id = $1
     FOR UPDATE`,
    [eventId],
  );

  const existing = existingResult.rows[0];

  if (!existing) {
    const retryResult = await client.query(
      `INSERT INTO stripe_events (
         id, type, payload, livemode, received_at, processing_status,
         processed_at, error, error_reason, signature_verified,
         customer_id, subscription_id, idempotency_key
       )
       VALUES ($1, $2, $3, $4, NOW(), 'processing', NULL, NULL, NULL, TRUE, $5, $6, $1)
       ON CONFLICT (id) DO NOTHING
       RETURNING id`,
      [eventId, eventType, payload, livemode, customerId, subscriptionId],
    );

    if (retryResult.rows.length > 0) {
      return { duplicate: false, eventRowId: eventId, status: 'claimed' };
    }

    throw new Error(`Unable to reserve Stripe event ${eventId}`);
  }

  const completed =
    String(existing.processing_status || '').toLowerCase() === 'completed' &&
    existing.processed_at &&
    !existing.error &&
    !existing.error_reason;

  if (completed) {
    return { duplicate: true, eventRowId: eventId, status: 'completed' };
  }

  await client.query(
    `UPDATE stripe_events
     SET type = $2,
         payload = $3,
         livemode = $4,
         received_at = COALESCE(received_at, NOW()),
         processing_status = 'processing',
         processed_at = NULL,
         error = NULL,
         error_reason = NULL,
         signature_verified = TRUE,
         customer_id = $5,
         subscription_id = $6,
         idempotency_key = $1
     WHERE id = $1`,
    [eventId, eventType, payload, livemode, customerId, subscriptionId],
  );

  return { duplicate: false, eventRowId: eventId, status: 'retry' };
}

export async function completeStripeWebhookEvent(
  client: StripeWebhookLedgerClient,
  eventId: string,
  processingMs: number,
): Promise<void> {
  await client.query(
    `UPDATE stripe_events
     SET processed_at = NOW(),
         processing_status = 'completed',
         processing_ms = $2,
         error = NULL,
         error_reason = NULL
     WHERE id = $1`,
    [eventId, Math.max(0, Math.round(processingMs))],
  );
}

export async function failStripeWebhookEvent(
  eventId: string,
  eventType: string,
  payload: unknown,
  errorMessage: string,
  livemode: boolean,
  customerId: string | null = null,
  subscriptionId: string | null = null,
): Promise<void> {
  const pool = getPool();
  const safeError = String(errorMessage || 'stripe-webhook-handler-failure').slice(0, 1500);

  await pool.query(
    `INSERT INTO stripe_events (
       id, type, payload, livemode, received_at, processing_status,
       processed_at, error, error_reason, processing_ms, signature_verified,
       customer_id, subscription_id, idempotency_key
     )
     VALUES ($1, $2, $3, $4, NOW(), 'failed', NULL, $5, $5, NULL, TRUE, $6, $7, $1)
     ON CONFLICT (id) DO UPDATE SET
       type = EXCLUDED.type,
       payload = EXCLUDED.payload,
       livemode = EXCLUDED.livemode,
       received_at = COALESCE(stripe_events.received_at, EXCLUDED.received_at),
       processing_status = 'failed',
       processed_at = NULL,
       error = EXCLUDED.error,
       error_reason = EXCLUDED.error_reason,
       processing_ms = EXCLUDED.processing_ms,
       signature_verified = TRUE,
       customer_id = EXCLUDED.customer_id,
       subscription_id = EXCLUDED.subscription_id,
       idempotency_key = EXCLUDED.idempotency_key`,
    [eventId, eventType, JSON.stringify(payload || {}), livemode, safeError, customerId, subscriptionId],
  );
}