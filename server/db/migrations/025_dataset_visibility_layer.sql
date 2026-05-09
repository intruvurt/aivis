-- ═══════════════════════════════════════════════════════════════════════════
-- Migration 025 — Dataset Visibility Distribution + Traceability Layer
-- AiVIS Platform — Production-grade, multi-tenant, idempotent
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. Extend dataset_entries with visibility-first fields ─────────────────
ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS visibility_score   FLOAT;
ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS drift_index        FLOAT;
ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS citation_probability FLOAT;
ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS last_visibility_update TIMESTAMPTZ;
ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS retrieval_context  JSONB;

-- ── 2. dataset_visibility — live bridge between entry + AiVIS engine ───────
CREATE TABLE IF NOT EXISTS dataset_visibility (
  id                  UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  dataset_entry_id    UUID         NOT NULL REFERENCES dataset_entries(id) ON DELETE CASCADE,
  user_id             UUID         NOT NULL,                          -- multi-tenant isolation
  visibility_score    FLOAT        NOT NULL DEFAULT 0,
  drift_index         FLOAT        NOT NULL DEFAULT 0,
  brag_confidence     FLOAT        NOT NULL DEFAULT 0,
  query_source        TEXT         NOT NULL DEFAULT '',
  url                 TEXT         NOT NULL DEFAULT '',
  exposure_count      INT          NOT NULL DEFAULT 0,
  model_id            TEXT,                                           -- which LLM observed this
  supervisor_run_id   TEXT,                                           -- links to llm_visibility_supervisor_runs
  last_seen           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dv_entry         ON dataset_visibility(dataset_entry_id, last_seen DESC);
CREATE INDEX IF NOT EXISTS idx_dv_user          ON dataset_visibility(user_id, last_seen DESC);
CREATE INDEX IF NOT EXISTS idx_dv_score         ON dataset_visibility(visibility_score DESC);
CREATE INDEX IF NOT EXISTS idx_dv_supervisor    ON dataset_visibility(supervisor_run_id) WHERE supervisor_run_id IS NOT NULL;

-- ── 3. dataset_citations — deterministic citation → entry linking ──────────
CREATE TABLE IF NOT EXISTS dataset_citations (
  id                  UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  dataset_entry_id    UUID         NOT NULL REFERENCES dataset_entries(id) ON DELETE CASCADE,
  user_id             UUID         NOT NULL,
  retrieval_event_id  TEXT         NOT NULL DEFAULT '',               -- ledger run_id / scan_id
  citation_hash       TEXT         NOT NULL,                          -- SHA-256(entry_id + url + query)
  authority_weight    FLOAT        NOT NULL DEFAULT 0,
  source_url          TEXT         NOT NULL DEFAULT '',
  model_id            TEXT,                                           -- which model cited this
  vertical            VARCHAR(30),
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_dataset_citations_hash UNIQUE (citation_hash)
);

CREATE INDEX IF NOT EXISTS idx_dc_entry         ON dataset_citations(dataset_entry_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dc_user          ON dataset_citations(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dc_retrieval     ON dataset_citations(retrieval_event_id);
CREATE INDEX IF NOT EXISTS idx_dc_authority     ON dataset_citations(authority_weight DESC);
CREATE INDEX IF NOT EXISTS idx_dc_vertical      ON dataset_citations(vertical) WHERE vertical IS NOT NULL;

-- ── 4. Index new dataset_entries columns ──────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_de_visibility_score ON dataset_entries(visibility_score DESC) WHERE visibility_score IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_de_drift_index      ON dataset_entries(drift_index DESC)      WHERE drift_index IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_de_last_vis_update  ON dataset_entries(last_visibility_update DESC) WHERE last_visibility_update IS NOT NULL;
