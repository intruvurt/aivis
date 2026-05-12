-- Migration 027: Unified payment mutation ledger
-- Used by checkout, subscription, invoice, and portal backfill paths.

CREATE TABLE IF NOT EXISTS payment_state_mutations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payment_id UUID REFERENCES payments(id) ON DELETE CASCADE,
  mutation_type VARCHAR(80) NOT NULL,
  source VARCHAR(40) NOT NULL,
  stripe_session_id VARCHAR(255),
  stripe_subscription_id VARCHAR(255),
  previous_status VARCHAR(50),
  new_status VARCHAR(50),
  previous_tier VARCHAR(50),
  new_tier VARCHAR(50),
  metadata JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_state_mutations_user_created
  ON payment_state_mutations(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_state_mutations_payment_created
  ON payment_state_mutations(payment_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_state_mutations_type_created
  ON payment_state_mutations(mutation_type, created_at DESC);