/**
 * Evidence Artifacts
 *
 * Store every piece of evidence with SHA256 integrity.
 * When someone asks "What did you actually extract from this page?",
 * the evidence artifacts answer with byte-for-byte proof.
 *
 * Supports reproducibility audit: "Can I re-verify using the same evidence?"
 */

import { createHash, randomBytes } from 'node:crypto';

export type ArtifactType =
  | 'raw_html' // Raw page HTML
  | 'structured_data' // JSON-LD blocks
  | 'robots_txt' // robots.txt content
  | 'llms_txt' // llms.txt content
  | 'ai_txt' // ai.txt content
  | 'content_signals' // content-signals.txt content
  | 'sitemap' // sitemap.xml content
  | 'screenshot' // Visual page snapshot
  | 'extraction_log' // Scraper execution log
  | 'evidence_bundle'; // Compressed bundle of all artifacts

export interface EvidenceArtifact {
  /** Unique ID: EA-{audit_id}-{hash}. */
  id: string;
  /** The audit this artifact belongs to. */
  audit_id: string;
  /** Type of artifact. */
  artifact_type: ArtifactType;
  /** URL where this artifact was fetched from (if applicable). */
  source_url?: string;
  /** Storage URI (S3, GCS, local path, etc.). */
  storage_uri: string;
  /** SHA256 hash of the artifact content. */
  sha256: string;
  /** Size in bytes. */
  size_bytes: number;
  /** MIME type (application/json, text/html, etc.). */
  content_type?: string;
  /** When the artifact was captured. */
  captured_at: string; // ISO 8601
  /** Metadata about the capture (version, method, etc.). */
  metadata?: Record<string, unknown>;
  /** Integrity signature (optional, for signed artifacts). */
  signature?: string;
  /** When the artifact was registered in the ledger. */
  created_at: string;
}

/**
 * Build an evidence artifact record.
 * The content is NOT stored in the database; only metadata + hash.
 */
export function buildEvidenceArtifact(
  auditId: string,
  artifactType: ArtifactType,
  content: Buffer | string,
  opts: {
    sourceUrl?: string;
    storageUri: string;
    contentType?: string;
    metadata?: Record<string, unknown>;
  },
): EvidenceArtifact {
  const buffer = typeof content === 'string' ? Buffer.from(content, 'utf-8') : content;
  const sha256 = createHash('sha256').update(buffer).digest('hex');

  return {
    id: `EA-${auditId}-${Date.now()}-${randomBytes(4).toString('hex')}`,
    audit_id: auditId,
    artifact_type: artifactType,
    source_url: opts.sourceUrl,
    storage_uri: opts.storageUri,
    sha256,
    size_bytes: buffer.length,
    content_type: opts.contentType,
    captured_at: new Date().toISOString(),
    metadata: opts.metadata,
    created_at: new Date().toISOString(),
  };
}

/**
 * Verify artifact integrity (re-hash the stored content and compare).
 */
export function verifyArtifactIntegrity(artifact: EvidenceArtifact, content: Buffer | string): boolean {
  const buffer = typeof content === 'string' ? Buffer.from(content, 'utf-8') : content;
  const recomputedHash = createHash('sha256').update(buffer).digest('hex');
  return recomputedHash === artifact.sha256;
}

/**
 * SQL schema for evidence_artifacts (append-only, immutable).
 */
export const EVIDENCE_ARTIFACTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS evidence_artifacts (
  id TEXT PRIMARY KEY NOT NULL,
  audit_id TEXT NOT NULL,
  artifact_type TEXT NOT NULL CHECK (artifact_type IN (
    'raw_html', 'structured_data', 'robots_txt', 'llms_txt', 'ai_txt',
    'content_signals', 'sitemap', 'screenshot', 'extraction_log', 'evidence_bundle'
  )),
  source_url TEXT,
  storage_uri TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
  content_type TEXT,
  captured_at TIMESTAMP WITH TIME ZONE NOT NULL,
  metadata JSONB,
  signature TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

  -- Integrity constraint: sha256 is a valid 256-bit hex string
  CONSTRAINT sha256_valid CHECK (LENGTH(sha256) = 64 AND sha256 ~ '^[0-9a-f]{64}$')
);

-- Append-only: no UPDATE/DELETE
CREATE INDEX IF NOT EXISTS idx_evidence_artifacts_audit_id
  ON evidence_artifacts(audit_id);

CREATE INDEX IF NOT EXISTS idx_evidence_artifacts_artifact_type
  ON evidence_artifacts(artifact_type);

CREATE INDEX IF NOT EXISTS idx_evidence_artifacts_sha256
  ON evidence_artifacts(sha256);

-- Read-only role
CREATE ROLE evidence_artifacts_viewer NOLOGIN;
GRANT CONNECT ON DATABASE aivis TO evidence_artifacts_viewer;
GRANT USAGE ON SCHEMA public TO evidence_artifacts_viewer;
GRANT SELECT ON evidence_artifacts TO evidence_artifacts_viewer;

-- Write role
CREATE ROLE evidence_artifacts_writer NOLOGIN;
GRANT CONNECT ON DATABASE aivis TO evidence_artifacts_writer;
GRANT USAGE ON SCHEMA public TO evidence_artifacts_writer;
GRANT INSERT, SELECT ON evidence_artifacts TO evidence_artifacts_writer;
REVOKE UPDATE, DELETE ON evidence_artifacts FROM evidence_artifacts_writer;
`;
