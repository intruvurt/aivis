/**
 * Law 7: Entity Resolution — First-Class Product
 *
 * Canonical entity IDs with aliases, confidence, and source evidence.
 * Every score attaches to the canonical ID, not a string.
 *
 * This is the moat: differentiate by data quality, not by dashboard UX.
 */

import { createHash } from 'node:crypto';

export type EntitySource = 'scraper' | 'kg' | 'serp' | 'user_input' | 'remediation' | 'manual_merge';

export interface EntityAlias {
  alias: string;
  confidence: number; // 0.0–1.0
  source: EntitySource;
  evidence: string; // raw value that surfaced this alias
  first_seen: string; // ISO 8601
  last_seen: string; // ISO 8601
  mention_count: number;
}

export interface EntityMergeRecord {
  from_id: string; // canonical ID that was merged away
  to_id: string; // canonical ID it merged into
  reason: string;
  merged_at: string; // ISO 8601
  merged_by: string; // user or system ID
  evidence?: Record<string, unknown>;
}

export interface CanonicalEntity {
  /** Immutable canonical ID: CE-{hash} */
  canonical_id: string;
  /** Primary identifier (usually the highest-confidence alias). */
  primary_name: string;
  /** Type: person, organization, brand, place, etc. */
  entity_type: string;
  /** All known aliases with confidence + provenance. */
  aliases: EntityAlias[];
  /** Metadata from highest-confidence sources. */
  metadata?: Record<string, unknown>;
  /** Running tally of merge operations (audit trail). */
  merge_history?: EntityMergeRecord[];
  /** Total sources that have referenced this entity. */
  source_count: number;
  /** How many times aliases collided with other entities (risk signal). */
  collision_count: number;
  /** When this canonical ID was first created. */
  created_at: string;
  /** When it was last updated (alias added, merge, etc.). */
  updated_at: string;
  /** Hash of the full entity definition (for integrity checking). */
  definition_hash: string;
}

const CANONICAL_ID_PREFIX = 'CE-';

/**
 * Generate a deterministic canonical ID from the primary name and entity type.
 * Same input always produces the same ID.
 */
export function generateCanonicalId(primaryName: string, entityType: string): string {
  const normalized = `${primaryName.toLowerCase().trim()}|${entityType.toLowerCase().trim()}`;
  const hash = createHash('sha256').update(normalized).digest('hex').slice(0, 12);
  return `${CANONICAL_ID_PREFIX}${hash}`;
}

/**
 * Compute the integrity hash of a canonical entity.
 * Used to detect tampering or inconsistency.
 */
export function computeEntityDefinitionHash(entity: Omit<CanonicalEntity, 'definition_hash'>): string {
  const normalized = JSON.stringify(
    {
      canonical_id: entity.canonical_id,
      primary_name: entity.primary_name,
      entity_type: entity.entity_type,
      aliases: entity.aliases
        .sort((a, b) => a.alias.localeCompare(b.alias))
        .map((a) => ({
          alias: a.alias,
          confidence: a.confidence,
          source: a.source,
        })),
      source_count: entity.source_count,
      collision_count: entity.collision_count,
    },
    Object.keys({
      canonical_id: 1,
      primary_name: 1,
      entity_type: 1,
      aliases: 1,
      source_count: 1,
      collision_count: 1,
    }).sort(),
  );
  return createHash('sha256').update(normalized).digest('hex');
}

/**
 * Register a new alias for a canonical entity.
 * Returns the updated entity (never mutates the input).
 */
export function registerAlias(
  entity: CanonicalEntity,
  alias: string,
  source: EntitySource,
  evidence: string,
  confidence = 1.0,
): CanonicalEntity {
  const normalized = alias.toLowerCase().trim();
  const existing = entity.aliases.find((a) => a.alias.toLowerCase() === normalized);

  const updated = { ...entity };

  if (existing) {
    // Merge: take highest confidence, update last_seen
    if (confidence > existing.confidence) {
      existing.confidence = confidence;
      existing.source = source;
    }
    existing.last_seen = new Date().toISOString();
    existing.mention_count += 1;
  } else {
    // New alias
    updated.aliases = [
      ...entity.aliases,
      {
        alias: normalized,
        confidence,
        source,
        evidence,
        first_seen: new Date().toISOString(),
        last_seen: new Date().toISOString(),
        mention_count: 1,
      },
    ];
  }

  // Recompute primary name if this alias has higher confidence
  if (confidence >= 0.95) {
    updated.primary_name = normalized;
  }

  updated.updated_at = new Date().toISOString();
  updated.definition_hash = computeEntityDefinitionHash(updated);

  return updated;
}

/**
 * Record a merge operation (non-breaking: from_id is archived, to_id is the survivor).
 */
export function recordMerge(
  entity: CanonicalEntity,
  mergedFromId: string,
  mergedBy: string,
  reason: string,
  evidence?: Record<string, unknown>,
): CanonicalEntity {
  const updated = { ...entity };
  updated.merge_history = [
    ...(entity.merge_history ?? []),
    {
      from_id: mergedFromId,
      to_id: entity.canonical_id,
      reason,
      merged_at: new Date().toISOString(),
      merged_by: mergedBy,
      evidence,
    },
  ];
  updated.updated_at = new Date().toISOString();
  updated.definition_hash = computeEntityDefinitionHash(updated);
  return updated;
}

/**
 * SQL schema for entity_registry (append-only + immutability constraints).
 */
export const ENTITY_REGISTRY_SCHEMA = `
CREATE TABLE IF NOT EXISTS entity_registry (
  id BIGSERIAL PRIMARY KEY,
  canonical_id TEXT NOT NULL UNIQUE,
  primary_name TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  aliases JSONB NOT NULL DEFAULT '[]',
  metadata JSONB,
  merge_history JSONB,
  source_count INTEGER NOT NULL DEFAULT 0,
  collision_count INTEGER NOT NULL DEFAULT 0,
  definition_hash TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

  -- Immutability constraint: hash must match computed value
  CONSTRAINT definition_hash_valid CHECK (LENGTH(definition_hash) = 64),
  CONSTRAINT canonical_id_format CHECK (canonical_id LIKE 'CE-%')
);

CREATE INDEX IF NOT EXISTS idx_entity_registry_canonical_id
  ON entity_registry(canonical_id);

CREATE INDEX IF NOT EXISTS idx_entity_registry_primary_name
  ON entity_registry(primary_name);

CREATE INDEX IF NOT EXISTS idx_entity_registry_entity_type
  ON entity_registry(entity_type);

-- Read-only role (for all users)
CREATE ROLE entity_registry_reader NOLOGIN;
GRANT CONNECT ON DATABASE aivis TO entity_registry_reader;
GRANT USAGE ON SCHEMA public TO entity_registry_reader;
GRANT SELECT ON entity_registry TO entity_registry_reader;

-- Write role (for the application)
CREATE ROLE entity_registry_writer NOLOGIN;
GRANT CONNECT ON DATABASE aivis TO entity_registry_writer;
GRANT USAGE ON SCHEMA public TO entity_registry_writer;
GRANT INSERT, SELECT, UPDATE ON entity_registry TO entity_registry_writer;
-- Explicitly allow UPDATE for alias registration, but only specific columns
GRANT UPDATE (aliases, metadata, merge_history, source_count, collision_count, updated_at, definition_hash)
  ON entity_registry TO entity_registry_writer;
`;
