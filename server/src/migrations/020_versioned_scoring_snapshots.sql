-- ============================================================
-- Migration 020: Versioned Scoring Snapshots + Velocity Index
-- ============================================================
-- Purpose: Persist deterministic scoring results as immutable
-- versioned snapshots for Citation Velocity reporting.
-- All scores originate from the rule engine + evidence ledger —
-- never from LLM output. This schema enforces that contract.
-- ============================================================

-- 1. Add scoring_version to audits table
-- Allows historical re-analysis without breaking velocity charts
-- when scoring algorithm weights are updated.
ALTER TABLE audits
  ADD COLUMN IF NOT EXISTS scoring_version VARCHAR(10) NOT NULL DEFAULT '1.0',
  ADD COLUMN IF NOT EXISTS score_cap INTEGER,
  ADD COLUMN IF NOT EXISTS hard_blockers JSONB;

CREATE INDEX IF NOT EXISTS idx_audits_scoring_version
  ON audits(scoring_version);

-- 2. Audit snapshots — versioned immutable score records
-- Each row is a point-in-time deterministic scoring result.
-- Linked to audits(id) and urls(id) for velocity windowing.
-- NOT used to store AI narrative — score must equal
-- the deterministic rule-engine output at scan time.
CREATE TABLE IF NOT EXISTS audit_snapshots (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  audit_id            UUID REFERENCES audits(id) ON DELETE CASCADE,
  url                 TEXT NOT NULL,
  scanned_at          TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  overall_score       INTEGER NOT NULL CHECK (overall_score >= 0 AND overall_score <= 100),
  score_cap           INTEGER CHECK (score_cap >= 0 AND score_cap <= 100),
  scoring_version     VARCHAR(10) NOT NULL DEFAULT '1.0',

  -- Deterministic category breakdown (rule engine output)
  categories          JSONB NOT NULL DEFAULT '{}',

  -- Hard blockers that triggered score cap (from 30-rule engine)
  hard_blockers       JSONB NOT NULL DEFAULT '[]',

  -- Reasoning codes explaining citation state (not AI narrative)
  citation_reason_codes TEXT[] NOT NULL DEFAULT '{}',

  -- Divergence signal: direction of score movement vs prior snapshot
  -- Values: 'improving' | 'declining' | 'stable' | 'first_scan'
  divergence_signal   JSONB,

  -- Immutability seal: hash of (audit_id || overall_score || scanned_at)
  -- Prevents post-write mutation of historical records.
  snapshot_hash       VARCHAR(64) NOT NULL,

  created_at          TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_snapshots_hash
  ON audit_snapshots(snapshot_hash);

CREATE INDEX IF NOT EXISTS idx_snapshots_url
  ON audit_snapshots(url);

CREATE INDEX IF NOT EXISTS idx_snapshots_scanned_at
  ON audit_snapshots(scanned_at DESC);

CREATE INDEX IF NOT EXISTS idx_snapshots_audit_id
  ON audit_snapshots(audit_id);

CREATE INDEX IF NOT EXISTS idx_snapshots_version_url
  ON audit_snapshots(scoring_version, url);


-- 3. Evidence ledger entries — BRAG_ID-linked evidence records
-- Extends cite_ledger_entries with first-class BRAG_ID and status
-- columns required for Fixpack queries and Velocity Trace reports.
-- Linked to audit_snapshots(id) for join-based audit trails.
CREATE TABLE IF NOT EXISTS evidence_ledger_entries (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_id         UUID REFERENCES audit_snapshots(id) ON DELETE CASCADE,
  audit_id            UUID REFERENCES audits(id) ON DELETE CASCADE,

  -- BRAG_ID: structured evidence identifier, e.g. 'ev_h2_04'
  brag_id             VARCHAR(50) NOT NULL,

  -- Claim type: what kind of evidence this record represents
  -- e.g. 'ENTITYDETECTED', 'SCHEMAPRESENT', 'CITATIONHIT', 'HARDBLOCKER'
  claim_type          VARCHAR(50) NOT NULL,

  -- Evidence status as determined by rule engine (never LLM)
  status              VARCHAR(20) NOT NULL CHECK (status IN ('present', 'partial', 'missing', 'invalid')),

  -- Weighted impact of this evidence entry on overall_score (0–100)
  impact_score        NUMERIC(5, 2) CHECK (impact_score >= 0 AND impact_score <= 100),

  -- Confidence level from deterministic evaluation (0.00–1.00)
  confidence          NUMERIC(3, 2) CHECK (confidence >= 0 AND confidence <= 1),

  -- Raw excerpt from the page proving this evidence entry
  raw_excerpt         TEXT,

  -- Heading or structural context where this evidence was detected
  location_heading    TEXT,

  created_at          TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_evidence_snapshot_id
  ON evidence_ledger_entries(snapshot_id);

CREATE INDEX IF NOT EXISTS idx_evidence_brag_id
  ON evidence_ledger_entries(brag_id);

CREATE INDEX IF NOT EXISTS idx_evidence_status
  ON evidence_ledger_entries(status);

CREATE INDEX IF NOT EXISTS idx_evidence_claim_type
  ON evidence_ledger_entries(claim_type);

-- Composite index for Fixpack query:
-- SELECT * FROM evidence_ledger_entries
--   WHERE snapshot_id = $latest_id AND status IN ('missing', 'invalid');
CREATE INDEX IF NOT EXISTS idx_evidence_fixpack
  ON evidence_ledger_entries(snapshot_id, status)
  WHERE status IN ('missing', 'invalid');


-- 4. Benchmark index — Sonar citation velocity per domain/query_set
-- Feeds the Sonar Benchmark page and industry velocity reports.
-- citation_velocity = citation_hits / total_probes over rolling window.
CREATE TABLE IF NOT EXISTS benchmark_index (
  domain              VARCHAR(255) NOT NULL,
  query_set_id        UUID NOT NULL,
  industry_segment    VARCHAR(50),
  citation_hits       INTEGER NOT NULL DEFAULT 0,
  total_probes        INTEGER NOT NULL DEFAULT 0,

  -- Derived: citation_hits / NULLIF(total_probes, 0) — stored for query perf
  citation_velocity   NUMERIC(10, 4) CHECK (citation_velocity >= 0 AND citation_velocity <= 1),

  last_indexed        TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  scoring_version     VARCHAR(10) NOT NULL DEFAULT '1.0',

  PRIMARY KEY (domain, query_set_id)
);

CREATE INDEX IF NOT EXISTS idx_benchmark_industry
  ON benchmark_index(industry_segment, citation_velocity DESC);

CREATE INDEX IF NOT EXISTS idx_benchmark_last_indexed
  ON benchmark_index(last_indexed DESC);


-- ============================================================
-- VELOCITY TREND QUERY (reference)
-- Use this window function to generate Score Movement charts:
--
-- SELECT
--   url,
--   scanned_at,
--   overall_score,
--   scoring_version,
--   LAG(overall_score) OVER (PARTITION BY url ORDER BY scanned_at) AS prev_score,
--   overall_score - LAG(overall_score) OVER (PARTITION BY url ORDER BY scanned_at) AS score_delta
-- FROM audit_snapshots
-- WHERE url = $1
--   AND scoring_version = '1.0'
-- ORDER BY scanned_at DESC
-- LIMIT 10;
-- ============================================================
