-- Migration 026: Unify the canonical Cite Ledger schema.
-- citation_ledger is the single immutable evidence source of truth.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION enforce_ledger_immutability()
RETURNS trigger AS $$
BEGIN
  IF COALESCE(current_setting('app.allow_ledger_mutation', true), 'off') = 'on' THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'immutable ledger: % is not allowed on %.%', TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TABLE IF NOT EXISTS sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  domain TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  source_type TEXT NOT NULL DEFAULT 'web' CHECK (source_type IN ('web','pdf','api','social','news')),
  authority_score FLOAT DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS citation_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_id UUID NOT NULL REFERENCES scan_runs(id) ON DELETE CASCADE,
  query_id UUID NOT NULL REFERENCES scan_queries(id),
  source_id UUID NOT NULL REFERENCES sources(id),
  source_type TEXT NOT NULL CHECK (source_type IN ('web','pdf','api','social','news')),
  position INTEGER NOT NULL,
  mentioned BOOLEAN NOT NULL DEFAULT false,
  cited BOOLEAN NOT NULL DEFAULT false,
  context TEXT,
  sentiment TEXT CHECK (sentiment IN ('positive','neutral','negative')),
  confidence NUMERIC(4,3) CHECK (confidence BETWEEN 0 AND 1),
  model TEXT NOT NULL,
  raw_evidence TEXT NOT NULL,
  extracted_signal JSONB NOT NULL DEFAULT '{}',
  evidence_hash TEXT NOT NULL,
  ledger_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
BEGIN
  IF to_regclass('public.citation_sources') IS NOT NULL THEN
    INSERT INTO sources (id, domain, url, source_type, authority_score, created_at)
    SELECT id, domain, url, 'web', authority_score, created_at
    FROM citation_sources
    ON CONFLICT (url) DO UPDATE SET
      domain = EXCLUDED.domain,
      authority_score = EXCLUDED.authority_score;
  END IF;
END;
$$;

ALTER TABLE citation_ledger DISABLE TRIGGER ALL;

ALTER TABLE citation_ledger
  ADD COLUMN IF NOT EXISTS source_type TEXT,
  ADD COLUMN IF NOT EXISTS raw_evidence TEXT,
  ADD COLUMN IF NOT EXISTS extracted_signal JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS evidence_hash TEXT,
  ADD COLUMN IF NOT EXISTS ledger_hash TEXT;

INSERT INTO scan_queries (scan_id, query, query_type, priority)
SELECT DISTINCT cl.scan_id, 'legacy migrated citation query', 'legacy', 0
FROM citation_ledger cl
WHERE cl.query_id IS NULL;

UPDATE citation_ledger cl
SET query_id = sq.id
FROM scan_queries sq
WHERE cl.query_id IS NULL
  AND sq.scan_id = cl.scan_id
  AND sq.query = 'legacy migrated citation query';

UPDATE citation_ledger cl
SET
  source_type = COALESCE(cl.source_type, 'web'),
  position = COALESCE(cl.position, 0),
  model = COALESCE(NULLIF(cl.model, ''), 'unknown'),
  raw_evidence = COALESCE(NULLIF(cl.raw_evidence, ''), NULLIF(cl.context, ''), s.url, 'legacy citation evidence'),
  extracted_signal = COALESCE(cl.extracted_signal, '{}'::jsonb),
  evidence_hash = COALESCE(cl.evidence_hash, encode(digest(COALESCE(NULLIF(cl.raw_evidence, ''), NULLIF(cl.context, ''), s.url, 'legacy citation evidence'), 'sha256'), 'hex')),
  ledger_hash = COALESCE(
    cl.ledger_hash,
    encode(digest(jsonb_build_object(
      'scan_id', cl.scan_id,
      'query_id', cl.query_id,
      'source_id', cl.source_id,
      'source_type', COALESCE(cl.source_type, 'web'),
      'position', COALESCE(cl.position, 0),
      'mentioned', cl.mentioned,
      'cited', cl.cited,
      'context', cl.context,
      'sentiment', cl.sentiment,
      'confidence', cl.confidence,
      'model', COALESCE(NULLIF(cl.model, ''), 'unknown'),
      'raw_evidence', COALESCE(NULLIF(cl.raw_evidence, ''), NULLIF(cl.context, ''), s.url, 'legacy citation evidence'),
      'extracted_signal', COALESCE(cl.extracted_signal, '{}'::jsonb),
      'evidence_hash', encode(digest(COALESCE(NULLIF(cl.raw_evidence, ''), NULLIF(cl.context, ''), s.url, 'legacy citation evidence'), 'sha256'), 'hex')
    )::text, 'sha256'), 'hex')
  )
FROM sources s
WHERE s.id = cl.source_id;

INSERT INTO sources (domain, url, source_type)
SELECT DISTINCT 'legacy.local', 'legacy://source/' || cl.id::text, COALESCE(cl.source_type, 'web')
FROM citation_ledger cl
WHERE cl.source_id IS NULL;

UPDATE citation_ledger cl
SET source_id = s.id
FROM sources s
WHERE cl.source_id IS NULL
  AND s.url = 'legacy://source/' || cl.id::text;

ALTER TABLE citation_ledger
  ALTER COLUMN query_id SET NOT NULL,
  ALTER COLUMN source_id SET NOT NULL,
  ALTER COLUMN source_type SET NOT NULL,
  ALTER COLUMN position SET NOT NULL,
  ALTER COLUMN model SET NOT NULL,
  ALTER COLUMN raw_evidence SET NOT NULL,
  ALTER COLUMN extracted_signal SET NOT NULL,
  ALTER COLUMN evidence_hash SET NOT NULL,
  ALTER COLUMN ledger_hash SET NOT NULL,
  ALTER COLUMN confidence TYPE NUMERIC(4,3) USING confidence::numeric;

ALTER TABLE citation_ledger
  DROP CONSTRAINT IF EXISTS citation_ledger_source_type_check,
  ADD CONSTRAINT citation_ledger_source_type_check CHECK (source_type IN ('web','pdf','api','social','news')),
  DROP CONSTRAINT IF EXISTS citation_ledger_sentiment_check,
  ADD CONSTRAINT citation_ledger_sentiment_check CHECK (sentiment IN ('positive','neutral','negative')),
  DROP CONSTRAINT IF EXISTS citation_ledger_confidence_check,
  ADD CONSTRAINT citation_ledger_confidence_check CHECK (confidence BETWEEN 0 AND 1);

ALTER TABLE citation_ledger
  DROP CONSTRAINT IF EXISTS citation_ledger_source_id_fkey,
  ADD CONSTRAINT citation_ledger_source_id_fkey FOREIGN KEY (source_id) REFERENCES sources(id),
  DROP CONSTRAINT IF EXISTS citation_ledger_query_id_fkey,
  ADD CONSTRAINT citation_ledger_query_id_fkey FOREIGN KEY (query_id) REFERENCES scan_queries(id);

DROP TRIGGER IF EXISTS trg_block_citation_ledger_update ON citation_ledger;
DROP TRIGGER IF EXISTS trg_block_citation_ledger_delete ON citation_ledger;
DROP TRIGGER IF EXISTS citation_ledger_immutable ON citation_ledger;
CREATE TRIGGER citation_ledger_immutable
  BEFORE UPDATE OR DELETE ON citation_ledger
  FOR EACH ROW EXECUTE FUNCTION enforce_ledger_immutability();

ALTER TABLE citation_ledger ENABLE TRIGGER ALL;

DO $$
BEGIN
  IF to_regclass('public.audit_evidence_entries') IS NOT NULL THEN
    CREATE TEMP TABLE _aee_unified_ledger_migration ON COMMIT DROP AS
    SELECT
      aee.*,
      gen_random_uuid() AS migrated_scan_id,
      gen_random_uuid() AS migrated_query_id,
      CASE
        WHEN aee.source_type IN ('mention_tracker') THEN 'social'
        WHEN aee.source_type IN ('ai_provider','rule_engine') THEN 'api'
        WHEN aee.source_type IN ('serp_service','citation_engine','trust_layer','entity_graph') THEN 'web'
        ELSE 'web'
      END AS migrated_source_type
    FROM audit_evidence_entries aee;

    INSERT INTO scan_runs (id, audit_id, url, domain, status)
    SELECT
      migrated_scan_id,
      CASE WHEN audit_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN audit_id::uuid ELSE NULL END,
      url,
      COALESCE(NULLIF(regexp_replace(url, '^https?://([^/]+).*$','\1'), url), 'legacy.local'),
      'completed'
    FROM _aee_unified_ledger_migration;

    INSERT INTO scan_queries (id, scan_id, query, query_type, priority)
    SELECT migrated_query_id, migrated_scan_id, COALESCE(NULLIF(extracted_signal, ''), 'legacy evidence signal'), source_type, 0
    FROM _aee_unified_ledger_migration;

    INSERT INTO sources (domain, url, source_type)
    SELECT DISTINCT
      COALESCE(NULLIF(regexp_replace(url, '^https?://([^/]+).*$','\1'), url), 'legacy.local'),
      url,
      migrated_source_type
    FROM _aee_unified_ledger_migration
    ON CONFLICT (url) DO UPDATE SET source_type = EXCLUDED.source_type;

    INSERT INTO citation_ledger (
      scan_id, query_id, source_id, source_type, position, mentioned, cited, context, sentiment,
      confidence, model, raw_evidence, extracted_signal, evidence_hash, ledger_hash, created_at
    )
    SELECT
      aee.migrated_scan_id,
      aee.migrated_query_id,
      s.id,
      aee.migrated_source_type,
      0,
      true,
      true,
      NULLIF(aee.interpretation, ''),
      NULL,
      LEAST(1, GREATEST(0, aee.confidence_score::numeric)),
      aee.source_type,
      aee.raw_evidence,
      jsonb_build_object(
        'signal', aee.extracted_signal,
        'source_metadata', aee.source_metadata,
        'confidence_basis', aee.confidence_basis,
        'interpretation', aee.interpretation,
        'entity_refs', aee.entity_refs,
        'related_findings', aee.related_findings,
        'tags', aee.tags,
        'legacy_audit_id', aee.audit_id,
        'legacy_evidence_id', aee.id
      ),
      COALESCE(aee.raw_evidence_hash, encode(digest(aee.raw_evidence, 'sha256'), 'hex')),
      COALESCE(aee.ledger_hash, encode(digest(aee.raw_evidence || aee.id::text, 'sha256'), 'hex')),
      aee.created_at
    FROM _aee_unified_ledger_migration aee
    JOIN sources s ON s.url = aee.url;
  END IF;
END;
$$;

DROP TABLE IF EXISTS audit_evidence_entries CASCADE;
