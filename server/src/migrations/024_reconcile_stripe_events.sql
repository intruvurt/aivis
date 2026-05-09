-- Migration 024: Reconcile stripe_events / stripe_webhook_events schema drift
-- 
-- Background:
--   - postgresql.ts bootstrap creates: stripe_events (id, type, payload, processed_at, error, created_at)
--   - migration 013 created:           stripe_webhook_events (stripe_event_id, event_type, livemode, ...)
--   - paymentController.ts writes to:  stripe_events (authoritative runtime table)
--
-- Resolution:
--   - Keep stripe_events as the canonical idempotency + audit table (runtime truth)
--   - Add columns to stripe_events so it is a superset of stripe_webhook_events
--   - Create stripe_webhook_events_v as a compatibility view over stripe_events
--   - stripe_webhook_events table (if it exists) is left in place for historical data

-- 1. Ensure stripe_events exists (idempotent, no-op if bootstrap already ran)
CREATE TABLE IF NOT EXISTS stripe_events (
  id           TEXT          PRIMARY KEY,
  type         TEXT          NOT NULL,
  payload      JSONB         NOT NULL,
  processed_at TIMESTAMPTZ,
  error        TEXT,
  created_at   TIMESTAMPTZ   DEFAULT NOW()
);

-- 2. Add columns to stripe_events to align with stripe_webhook_events schema
ALTER TABLE stripe_events
  ADD COLUMN IF NOT EXISTS livemode      BOOLEAN   DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS processing_ms INTEGER;

-- 3. Ensure base indexes exist
CREATE INDEX IF NOT EXISTS idx_stripe_events_type_created  ON stripe_events (type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stripe_events_processed     ON stripe_events (processed_at DESC);
CREATE INDEX IF NOT EXISTS idx_stripe_events_livemode      ON stripe_events (livemode);

-- 4. Create compatibility view for any queries that reference stripe_webhook_events
--    If migration 013 already created the real table, the view will be skipped in favour
--    of the real table — this CREATE OR REPLACE only fires if the name resolves to a view.
--    Drop the view first if it exists, then recreate to keep this idempotent.
DROP VIEW IF EXISTS stripe_webhook_events_compat;

CREATE OR REPLACE VIEW stripe_webhook_events_compat AS
  SELECT
    id              AS stripe_event_id,
    type            AS event_type,
    COALESCE(livemode, FALSE) AS livemode,
    processed_at,
    processing_ms,
    error,
    payload
  FROM stripe_events;

-- Note: The physical stripe_webhook_events table (from migration 013) is retained
-- for historical data. New code should only write to stripe_events.
-- If you want to fully consolidate, run:
--   INSERT INTO stripe_events (id, type, livemode, processing_ms, processed_at, error, payload)
--   SELECT stripe_event_id, event_type, livemode, processing_ms, processed_at, error, payload
--   FROM stripe_webhook_events
--   ON CONFLICT (id) DO NOTHING;
--   DROP TABLE stripe_webhook_events;
