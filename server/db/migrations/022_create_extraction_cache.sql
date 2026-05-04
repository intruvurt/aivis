-- Extraction cache: prevents duplicate paid crawl/extraction within a strict TTL window.
-- Keyed by SHA-256 URL hash to keep index width stable and lookup predictable.

CREATE TABLE IF NOT EXISTS extraction_cache (
  url_hash CHAR(64) PRIMARY KEY,
  url TEXT NOT NULL,
  data JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_extraction_cache_url_hash_format CHECK (url_hash ~ '^[0-9a-f]{64}$')
);

CREATE INDEX IF NOT EXISTS idx_extraction_created_at ON extraction_cache(created_at DESC);
