-- Entity graph ingestion is cite-ledger-native: every mention must point at a
-- canonical immutable citation_ledger row and carry its evidence hash.

CREATE TABLE IF NOT EXISTS entity_mentions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  scan_id UUID NOT NULL REFERENCES scan_runs(id) ON DELETE CASCADE,
  cite_ledger_id UUID NOT NULL REFERENCES citation_ledger(id) ON DELETE CASCADE,
  evidence_hash TEXT NOT NULL,
  claim_text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (cite_ledger_id, entity_id, claim_text)
);

ALTER TABLE entity_mentions
  ADD COLUMN IF NOT EXISTS cite_ledger_id UUID REFERENCES citation_ledger(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS evidence_hash TEXT;

DELETE FROM entity_mentions WHERE cite_ledger_id IS NULL OR evidence_hash IS NULL;

ALTER TABLE entity_mentions
  ALTER COLUMN cite_ledger_id SET NOT NULL,
  ALTER COLUMN evidence_hash SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_entity_mentions_scan ON entity_mentions(scan_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_entity_mentions_entity ON entity_mentions(entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_entity_mentions_cite_ledger ON entity_mentions(cite_ledger_id);
CREATE INDEX IF NOT EXISTS idx_entity_mentions_evidence_hash ON entity_mentions(evidence_hash);
