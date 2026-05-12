-- Migration 026: Stripe webhook safety hardening
-- Adds durable event metadata so webhook processing can be claimed,
-- completed, retried, and audited without losing duplicate protection.

ALTER TABLE stripe_events
  ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS processing_status TEXT,
  ADD COLUMN IF NOT EXISTS error_reason TEXT,
  ADD COLUMN IF NOT EXISTS signature_verified BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS customer_id TEXT,
  ADD COLUMN IF NOT EXISTS subscription_id TEXT,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE INDEX IF NOT EXISTS idx_stripe_events_status_created
  ON stripe_events (processing_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stripe_events_idempotency
  ON stripe_events (idempotency_key)
  WHERE idempotency_key IS NOT NULL;
