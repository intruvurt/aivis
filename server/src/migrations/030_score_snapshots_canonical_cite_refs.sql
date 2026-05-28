-- Migration 030: Anchor score snapshot citation refs to canonical citation_ledger rows.
-- citation_ledger.evidence_hash is the evidence truth for score lineage anchors.

ALTER TABLE audit_score_citation_refs
  ADD COLUMN IF NOT EXISTS cite_ledger_id UUID REFERENCES citation_ledger(id),
  ADD COLUMN IF NOT EXISTS evidence_hash TEXT;

UPDATE audit_score_citation_refs refs
SET cite_ledger_id = cl.id,
    evidence_hash = cl.evidence_hash
FROM audit_score_snapshots snap
JOIN scan_runs sr ON sr.id = snap.audit_id OR sr.audit_id = snap.audit_id
JOIN citation_ledger cl ON cl.scan_id = sr.id
WHERE refs.audit_id = snap.audit_id
  AND refs.cite_ledger_id IS NULL
  AND refs.cite_hash = cl.evidence_hash;

-- Drop unresolved legacy rows. They referenced pre-canonical hashes and cannot prove score lineage.
DELETE FROM audit_score_citation_refs
WHERE cite_ledger_id IS NULL
   OR evidence_hash IS NULL;

ALTER TABLE audit_score_citation_refs
  ALTER COLUMN cite_ledger_id SET NOT NULL,
  ALTER COLUMN evidence_hash SET NOT NULL;

DELETE FROM audit_score_citation_refs a
USING audit_score_citation_refs b
WHERE a.audit_id = b.audit_id
  AND a.layer = b.layer
  AND a.cite_ledger_id = b.cite_ledger_id
  AND a.ctid < b.ctid;

ALTER TABLE audit_score_citation_refs
  DROP CONSTRAINT IF EXISTS audit_score_citation_refs_pkey;

ALTER TABLE audit_score_citation_refs
  ADD PRIMARY KEY (audit_id, layer, cite_ledger_id);

CREATE INDEX IF NOT EXISTS idx_ascr_audit_layer
  ON audit_score_citation_refs(audit_id, layer);

CREATE INDEX IF NOT EXISTS idx_ascr_cite_ledger
  ON audit_score_citation_refs(cite_ledger_id);

CREATE INDEX IF NOT EXISTS idx_ascr_evidence_hash
  ON audit_score_citation_refs(evidence_hash);
