/**
 * Determinism Manifests — Model-Agnostic Audit Fingerprinting
 *
 * CRITICAL: AiVIS is NOT architecturally dependent on any single model.
 * Every audit captures its exact inference fingerprint:
 *
 *   {
 *     "model": "gpt-4.1-mini",
 *     "model_snapshot": "gpt-4.1-mini-2025-04-14",
 *     "prompt_hash": "sha256...",
 *     "commit_sha": "abc123...",
 *     "audit_version": "7.2.1"
 *   }
 *
 * This allows:
 *   - Swapping models (GPT-4 → Claude → Gemini) without breaking reproducibility
 *   - Replaying audits with different models to detect regressions
 *   - A/B testing model changes
 *   - Proving which exact model version was used
 *   - Vendor-neutral positioning
 *
 * When someone asks "Can I reproduce this audit six months from now?",
 * the answer is: "Yes, with THIS exact manifest."
 */

import { createHash } from 'node:crypto';

export interface ModelFingerprint {
  /** Model identifier (e.g., "gpt-4.1-mini", "claude-3-opus", "gemini-2.0-pro"). */
  model: string;
  /** Model snapshot timestamp (e.g., "gpt-4.1-mini-2025-04-14"). */
  model_snapshot: string;
  /** Provider (e.g., "openrouter", "anthropic", "google", "custom"). */
  provider: string;
  /** Exact model version hash (for tracking minor updates within a snapshot). */
  version_hash: string;
  /** Inference settings (temperature, max_tokens, etc.) — JSON serialized. */
  inference_config?: string; // JSON stringified for determinism
  /** Whether this model was used for the primary analysis. */
  is_primary: boolean;
  /** Model role: 'primary', 'confirmation', 'fallback'. */
  role: 'primary' | 'confirmation' | 'fallback';
}

export interface PromptFingerprint {
  /** Prompt name/key (e.g., "audit_summary", "evidence_analyzer"). */
  prompt_key: string;
  /** SHA256 of the exact prompt template used. */
  prompt_hash: string;
  /** Prompt version (for tracking template changes). */
  prompt_version: string;
  /** System context hash (if applicable). */
  system_context_hash?: string;
}

export interface DeterminismManifest {
  /** Unique ID: DM-{audit_id}-{hash}. */
  id: string;
  /** The audit this manifest describes. */
  audit_id: string;

  // ── Code & Infrastructure ────────────────────────────────────────────────────
  /** Code version (git commit SHA). */
  commit_sha: string;
  /** Audit framework version (e.g., "7.2.1"). */
  audit_version: string;

  // ── Scoring & Rules ──────────────────────────────────────────────────────────
  /** Scoring engine version. */
  scoring_version: string;
  /** Rule weights and thresholds hash (changes = different scores). */
  rule_config_hash: string;

  // ── Evidence & Extraction ────────────────────────────────────────────────────
  /** Evidence extraction version. */
  evidence_extraction_version: string;
  /** Entity resolution version. */
  entity_resolution_version: string;
  /** Grounding/finding generator version. */
  grounding_version: string;

  // ── Model Fingerprint (THE KEY: model-agnostic) ──────────────────────────────
  /** Primary model + fallback chain. */
  models: ModelFingerprint[];
  /** Prompt templates used (all hashed for privacy + determinism). */
  prompts: PromptFingerprint[];
  /** Whether this audit used AI inference (false = purely deterministic). */
  is_ai_assisted: boolean;

  // ── Timestamps & Integrity ───────────────────────────────────────────────────
  /** When this audit was run. */
  audit_timestamp: string; // ISO 8601
  /** Full manifest hash (for integrity checking). */
  manifest_hash: string;
  /** When the manifest was created. */
  created_at: string;

  // ── Optional: Extra Context ──────────────────────────────────────────────────
  /** Training corpus fingerprint (if applicable). */
  corpus_hash?: string;
  /** Any other metadata relevant to reproducibility. */
  metadata?: Record<string, unknown>;
}

/**
 * Compute the integrity hash of a determinism manifest.
 * Deterministic: same input → same hash always.
 */
function computeManifestHash(manifest: Omit<DeterminismManifest, 'manifest_hash'>): string {
  const normalized = JSON.stringify(
    {
      audit_id: manifest.audit_id,
      commit_sha: manifest.commit_sha,
      audit_version: manifest.audit_version,
      scoring_version: manifest.scoring_version,
      rule_config_hash: manifest.rule_config_hash,
      evidence_extraction_version: manifest.evidence_extraction_version,
      entity_resolution_version: manifest.entity_resolution_version,
      grounding_version: manifest.grounding_version,
      // Sort models by model name for determinism
      models: manifest.models
        .sort((a, b) => a.model.localeCompare(b.model))
        .map((m) => ({
          model: m.model,
          model_snapshot: m.model_snapshot,
          provider: m.provider,
          version_hash: m.version_hash,
          is_primary: m.is_primary,
          role: m.role,
        })),
      // Sort prompts by key for determinism
      prompts: manifest.prompts
        .sort((a, b) => a.prompt_key.localeCompare(b.prompt_key))
        .map((p) => ({
          prompt_key: p.prompt_key,
          prompt_hash: p.prompt_hash,
          prompt_version: p.prompt_version,
        })),
      is_ai_assisted: manifest.is_ai_assisted,
      audit_timestamp: manifest.audit_timestamp,
    },
    Object.keys({
      audit_id: 1,
      commit_sha: 1,
      audit_version: 1,
      scoring_version: 1,
      rule_config_hash: 1,
      evidence_extraction_version: 1,
      entity_resolution_version: 1,
      grounding_version: 1,
      models: 1,
      prompts: 1,
      is_ai_assisted: 1,
      audit_timestamp: 1,
    }).sort(),
  );
  return createHash('sha256').update(normalized).digest('hex');
}

/**
 * Build a determinism manifest for an audit.
 * This is the "recipe card" that proves reproducibility AND model independence.
 */
export function buildDeterminismManifest(opts: {
  auditId: string;
  commitSha: string;
  auditVersion: string;
  scoringVersion: string;
  ruleConfigHash: string;
  evidenceExtractionVersion: string;
  entityResolutionVersion: string;
  groundingVersion: string;
  /** Model(s) used for this audit (in preference order). */
  models: ModelFingerprint[];
  /** Prompt templates used (all hashed). */
  prompts: PromptFingerprint[];
  /** Whether AI inference was used (vs. purely deterministic). */
  isAiAssisted?: boolean;
  auditTimestamp?: string;
  corpusHash?: string;
  metadata?: Record<string, unknown>;
}): DeterminismManifest {
  const manifest = {
    id: `DM-${opts.auditId}-${Date.now()}`,
    audit_id: opts.auditId,
    commit_sha: opts.commitSha,
    audit_version: opts.auditVersion,
    scoring_version: opts.scoringVersion,
    rule_config_hash: opts.ruleConfigHash,
    evidence_extraction_version: opts.evidenceExtractionVersion,
    entity_resolution_version: opts.entityResolutionVersion,
    grounding_version: opts.groundingVersion,
    models: opts.models,
    prompts: opts.prompts,
    is_ai_assisted: opts.isAiAssisted ?? false,
    audit_timestamp: opts.auditTimestamp || new Date().toISOString(),
    corpus_hash: opts.corpusHash,
    metadata: opts.metadata,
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
    audit_version: manifest.audit_version,
    scoring_version: manifest.scoring_version,
    rule_config_hash: manifest.rule_config_hash,
    evidence_extraction_version: manifest.evidence_extraction_version,
    entity_resolution_version: manifest.entity_resolution_version,
    grounding_version: manifest.grounding_version,
    models: manifest.models,
    prompts: manifest.prompts,
    is_ai_assisted: manifest.is_ai_assisted,
    audit_timestamp: manifest.audit_timestamp,
    corpus_hash: manifest.corpus_hash,
    metadata: manifest.metadata,
    created_at: manifest.created_at,
  });

  return manifest.manifest_hash === expectedHash;
}

/**
 * Extract the primary model from a manifest.
 * Returns the first model marked as 'primary' role, or the first model if none marked.
 */
export function getPrimaryModel(manifest: DeterminismManifest): ModelFingerprint | undefined {
  return manifest.models.find((m) => m.role === 'primary') || manifest.models[0];
}

/**
 * Check if a manifest's model(s) can be reproduced.
 * Returns false if a model snapshot is no longer available.
 */
export function isModelReproducible(manifest: DeterminismManifest, availableSnapshots: string[]): boolean {
  // All models used must still be available
  return manifest.models.every((m) => availableSnapshots.includes(m.model_snapshot));
}

/**
 * SQL schema for determinism_manifests (append-only, immutable).
 *
 * This table is the "source of truth" for audit reproducibility.
 * Every audit has exactly one manifest.
 */
export const DETERMINISM_MANIFESTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS determinism_manifests (
  id TEXT PRIMARY KEY NOT NULL,
  audit_id TEXT NOT NULL UNIQUE,
  commit_sha TEXT NOT NULL,
  audit_version TEXT NOT NULL,
  scoring_version TEXT NOT NULL,
  rule_config_hash TEXT NOT NULL,
  evidence_extraction_version TEXT NOT NULL,
  entity_resolution_version TEXT NOT NULL,
  grounding_version TEXT NOT NULL,
  models JSONB NOT NULL, -- Array of ModelFingerprint
  prompts JSONB NOT NULL, -- Array of PromptFingerprint
  is_ai_assisted BOOLEAN NOT NULL DEFAULT false,
  corpus_hash TEXT,
  metadata JSONB,
  audit_timestamp TIMESTAMP WITH TIME ZONE NOT NULL,
  manifest_hash TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

  -- Immutability constraints
  CONSTRAINT manifest_hash_valid CHECK (LENGTH(manifest_hash) = 64),
  CONSTRAINT rule_config_hash_valid CHECK (LENGTH(rule_config_hash) = 64),
  CONSTRAINT commit_sha_valid CHECK (LENGTH(commit_sha) IN (40, 64)), -- SHA-1 or SHA-256
  CONSTRAINT models_not_empty CHECK (jsonb_array_length(models) > 0)
);

-- Append-only: no UPDATE/DELETE
CREATE INDEX IF NOT EXISTS idx_determinism_manifests_audit_id
  ON determinism_manifests(audit_id);

CREATE INDEX IF NOT EXISTS idx_determinism_manifests_commit_sha
  ON determinism_manifests(commit_sha);

CREATE INDEX IF NOT EXISTS idx_determinism_manifests_is_ai_assisted
  ON determinism_manifests(is_ai_assisted);

-- For finding audits that used a specific model
CREATE INDEX IF NOT EXISTS idx_determinism_manifests_models
  ON determinism_manifests USING GIN (models);

-- Read-only role (auditors, compliance, users asking "reproduce this?")
CREATE ROLE determinism_manifests_viewer NOLOGIN;
GRANT CONNECT ON DATABASE aivis TO determinism_manifests_viewer;
GRANT USAGE ON SCHEMA public TO determinism_manifests_viewer;
GRANT SELECT ON determinism_manifests TO determinism_manifests_viewer;

-- Write role (application during audit)
CREATE ROLE determinism_manifests_writer NOLOGIN;
GRANT CONNECT ON DATABASE aivis TO determinism_manifests_writer;
GRANT USAGE ON SCHEMA public TO determinism_manifests_writer;
GRANT INSERT, SELECT ON determinism_manifests TO determinism_manifests_writer;
REVOKE UPDATE, DELETE ON determinism_manifests FROM determinism_manifests_writer;
`;
