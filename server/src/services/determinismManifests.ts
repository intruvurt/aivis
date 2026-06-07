/**
 * Determinism Manifests
 *
 * Track all versioned components that affect audit reproducibility:
 *   - Model versions (LLM provider + version)
 *   - Prompt hashes (exact prompts used)
 *   - Corpus hash (training data fingerprint, if applicable)
 *   - Commit SHA (code version)
 *   - Entity graph version
 *   - Scoring version (rule weights, thresholds)
 *   - Evidence extraction version
 *
 * When someone asks "Can I reproduce this audit six months from now?",
 * the answer is: "Yes, IF you have these exact component versions."
 *
 * This manifest IS the answer.
 */

import { createHash } from 'node:crypto';

export interface DeterminismManifest {
  /** Unique ID: DM-{audit_id}-{hash}. */
  id: string;
  /** The audit this manifest describes. */
  audit_id: string;
  /** Code version (git commit SHA). */
  commit_sha: string;
  /** Scoring engine version (e.g., "3.2.1"). */
  scoring_version: string;
  /** Rule weights and thresholds hash. */
  rule_config_hash: string;
  /** Evidence extraction version. */
  evidence_extraction_version: string;
  /** Entity resolution version. */
  entity_resolution_version: string;
  /** Grounding/finding generator version. */
  grounding_version: string;
  /** Model(s) used for analysis (optional, for AI-assisted audits). */
  models?: Array<{
    provider: string; // 'openrouter', 'anthropic', etc.
    model: string; // 'gpt-4-turbo', 'claude-3-opus', etc.
    version: string;
  }>;
  /** Prompt templates used (hashed for privacy). */
  prompt_hashes?: Record<string, string>; // { [prompt_name]: sha256 }
  /** Training corpus fingerprint (if applicable). */
  corpus_hash?: string;
  /** When this audit was run. */
  audit_timestamp: string; // ISO 8601
  /** Full manifest hash (for integrity). */
  manifest_hash: string;
  /** When the manifest was created. */
  created_at: string;
}

/**
 * Compute the integrity hash of a determinism manifest.
 */
function computeManifestHash(manifest: Omit<DeterminismManifest, 'manifest_hash'>): string {
  const normalized = JSON.stringify(
    {
      audit_id: manifest.audit_id,
      commit_sha: manifest.commit_sha,
      scoring_version: manifest.scoring_version,
      rule_config_hash: manifest.rule_config_hash,
      evidence_extraction_version: manifest.evidence_extraction_version,
      entity_resolution_version: manifest.entity_resolution_version,
      grounding_version: manifest.grounding_version,
      models: manifest.models?.sort((a, b) => a.model.localeCompare(b.model)),
      prompt_hashes: manifest.prompt_hashes,
      corpus_hash: manifest.corpus_hash,
      audit_timestamp: manifest.audit_timestamp,
    },
    Object.keys({
      audit_id: 1,
      commit_sha: 1,
      scoring_version: 1,
      rule_config_hash: 1,
      evidence_extraction_version: 1,
      entity_resolution_version: 1,
      grounding_version: 1,
      models: 1,
      prompt_hashes: 1,
      corpus_hash: 1,
      audit_timestamp: 1,
    }).sort(),
  );
  return createHash('sha256').update(normalized).digest('hex');
}

/**
 * Build a determinism manifest for an audit.
 * This is the "recipe card" that proves reproducibility.
 */
export function buildDeterminismManifest(opts: {
  auditId: string;
  commitSha: string;
  scoringVersion: string;
  ruleConfigHash: string;
  evidenceExtractionVersion: string;
  entityResolutionVersion: string;
  groundingVersion: string;
  models?: Array<{ provider: string; model: string; version: string }>;
  promptHashes?: Record<string, string>;
  corpusHash?: string;
  auditTimestamp?: string;
}): DeterminismManifest {
  const manifest = {
    id: `DM-${opts.auditId}-${Date.now()}`,
    audit_id: opts.auditId,
    commit_sha: opts.commitSha,
    scoring_version: opts.scoringVersion,
    rule_config_hash: opts.ruleConfigHash,
    evidence_extraction_version: opts.evidenceExtractionVersion,
    entity_resolution_version: opts.entityResolutionVersion,
    grounding_version: opts.groundingVersion,
    models: opts.models,
    prompt_hashes: opts.promptHashes,
    corpus_hash: opts.corpusHash,
    audit_timestamp: opts.auditTimestamp || new Date().toISOString(),
    created_at: new Date().toISOString(),
  };

  return {
    ...manifest,
    manifest_hash: computeManifestHash(manifest),
  };
}

/**
 * Verify a manifest's integrity.
 */
export function verifyManifest(manifest: DeterminismManifest): boolean {
  const expectedHash = computeManifestHash({
    id: manifest.id,
    audit_id: manifest.audit_id,
    commit_sha: manifest.commit_sha,
    scoring_version: manifest.scoring_version,
    rule_config_hash: manifest.rule_config_hash,
    evidence_extraction_version: manifest.evidence_extraction_version,
    entity_resolution_version: manifest.entity_resolution_version,
    grounding_version: manifest.grounding_version,
    models: manifest.models,
    prompt_hashes: manifest.prompt_hashes,
    corpus_hash: manifest.corpus_hash,
    audit_timestamp: manifest.audit_timestamp,
    created_at: manifest.created_at,
  });

  return manifest.manifest_hash === expectedHash;
}

/**
 * SQL schema for determinism_manifests (append-only, immutable).
 */
export const DETERMINISM_MANIFESTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS determinism_manifests (
  id TEXT PRIMARY KEY NOT NULL,
  audit_id TEXT NOT NULL,
  commit_sha TEXT NOT NULL,
  scoring_version TEXT NOT NULL,
  rule_config_hash TEXT NOT NULL,
  evidence_extraction_version TEXT NOT NULL,
  entity_resolution_version TEXT NOT NULL,
  grounding_version TEXT NOT NULL,
  models JSONB,
  prompt_hashes JSONB,
  corpus_hash TEXT,
  audit_timestamp TIMESTAMP WITH TIME ZONE NOT NULL,
  manifest_hash TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

  -- Immutability constraints
  CONSTRAINT manifest_hash_valid CHECK (LENGTH(manifest_hash) = 64),
  CONSTRAINT rule_config_hash_valid CHECK (LENGTH(rule_config_hash) = 64),
  CONSTRAINT commit_sha_valid CHECK (LENGTH(commit_sha) IN (40, 64)) -- SHA-1 or SHA-256
);

-- Append-only: no UPDATE/DELETE
CREATE INDEX IF NOT EXISTS idx_determinism_manifests_audit_id
  ON determinism_manifests(audit_id);

CREATE INDEX IF NOT EXISTS idx_determinism_manifests_commit_sha
  ON determinism_manifests(commit_sha);

-- Read-only role
CREATE ROLE determinism_manifests_viewer NOLOGIN;
GRANT CONNECT ON DATABASE aivis TO determinism_manifests_viewer;
GRANT USAGE ON SCHEMA public TO determinism_manifests_viewer;
GRANT SELECT ON determinism_manifests TO determinism_manifests_viewer;

-- Write role
CREATE ROLE determinism_manifests_writer NOLOGIN;
GRANT CONNECT ON DATABASE aivis TO determinism_manifests_writer;
GRANT USAGE ON SCHEMA public TO determinism_manifests_writer;
GRANT INSERT, SELECT ON determinism_manifests TO determinism_manifests_writer;
REVOKE UPDATE, DELETE ON determinism_manifests FROM determinism_manifests_writer;
`;
