/**
 * Canonical Entity Persistence Service
 *
 * Stores one authoritative identity record per audited entity.
 * Enforces uniqueness on (normalized_name, primary_domain).
 * Does NOT auto-merge — requires domain/entity evidence for merges.
 *
 * Backfill: run in dry-run mode first with collision report before live writes.
 */

import { createHash } from 'node:crypto';
import { getPool, executeTransaction } from './postgresql.js';
import {
    generateEntityId,
    normalizeEntityName,
    detectBrokenForms,
    type CanonicalEntityIdentity,
    type EntityAlias,
    type CanonicalEntityType,
} from '@aivis/shared-types';

// ─── Persisted Record Shape ──────────────────────────────────────────────────

export interface PersistedCanonicalEntity {
    entityId: string;
    workspaceId: string | null;
    displayName: string;
    normalizedName: string;
    primaryDomain: string;
    entityType: CanonicalEntityType;
    aliases: EntityAlias[];
    sameAs: string[];
    productNames: string[];
    sourceEvidenceIds: string[];
    confidence: number;
    definitionHash: string;
    createdAt: string;
    updatedAt: string;
}

// ─── Resolution Result ───────────────────────────────────────────────────────

export type CanonicalResolutionAction = 'created' | 'matched' | 'merged';

export interface CanonicalResolutionResult {
    action: CanonicalResolutionAction;
    entity: PersistedCanonicalEntity;
    method: 'exact_normalized' | 'exact_alias' | 'fuzzy' | 'broken_form' | 'new';
    confidence: number;
    mergedEntityIds?: string[];
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function computeDefinitionHash(entity: {
    entityId: string;
    displayName: string;
    normalizedName: string;
    primaryDomain: string;
    entityType: string;
    aliases: EntityAlias[];
}): string {
    const material = JSON.stringify({
        entityId: entity.entityId,
        displayName: entity.displayName,
        normalizedName: entity.normalizedName,
        primaryDomain: entity.primaryDomain,
        entityType: entity.entityType,
        aliases: entity.aliases
            .sort((a, b) => a.alias.localeCompare(b.alias))
            .map(a => ({ alias: a.alias, source: a.source, confidence: a.confidence })),
    });
    return createHash('sha256').update(material).digest('hex');
}

function rowToEntity(row: any): PersistedCanonicalEntity {
    return {
        entityId: row.entity_id,
        workspaceId: row.workspace_id,
        displayName: row.display_name,
        normalizedName: row.normalized_name,
        primaryDomain: row.primary_domain,
        entityType: row.entity_type,
        aliases: typeof row.aliases === 'string' ? JSON.parse(row.aliases) : (row.aliases ?? []),
        sameAs: typeof row.same_as === 'string' ? JSON.parse(row.same_as) : (row.same_as ?? []),
        productNames: typeof row.product_names === 'string' ? JSON.parse(row.product_names) : (row.product_names ?? []),
        sourceEvidenceIds: typeof row.source_evidence_ids === 'string' ? JSON.parse(row.source_evidence_ids) : (row.source_evidence_ids ?? []),
        confidence: Number(row.confidence),
        definitionHash: row.definition_hash,
        createdAt: row.created_at?.toISOString?.() ?? String(row.created_at),
        updatedAt: row.updated_at?.toISOString?.() ?? String(row.updated_at),
    };
}

// ─── Alias Merge ─────────────────────────────────────────────────────────────

function mergeAliases(existing: EntityAlias[], incoming: EntityAlias[]): EntityAlias[] {
    const byNormalized = new Map<string, EntityAlias>();

    for (const a of existing) {
        const key = normalizeEntityName(a.alias);
        byNormalized.set(key, { ...a, normalized: key });
    }

    for (const a of incoming) {
        const key = normalizeEntityName(a.alias);
        const prev = byNormalized.get(key);
        if (prev) {
            prev.confidence = Math.max(prev.confidence, a.confidence);
            prev.lastSeen = a.lastSeen > prev.lastSeen ? a.lastSeen : prev.lastSeen;
            prev.mentionCount = Math.max(prev.mentionCount, a.mentionCount);
        } else {
            byNormalized.set(key, { ...a, normalized: key });
        }
    }

    return Array.from(byNormalized.values());
}

// ─── Core Operations ─────────────────────────────────────────────────────────

/**
 * Upsert a canonical entity. Uniqueness enforced on (normalized_name, primary_domain).
 * If a match exists, merges aliases — does NOT auto-merge distinct entities.
 */
export async function upsertCanonicalEntity(opts: {
    displayName: string;
    primaryDomain: string;
    entityType: CanonicalEntityType;
    aliases?: EntityAlias[];
    sameAs?: string[];
    productNames?: string[];
    sourceEvidenceIds?: string[];
    confidence?: number;
    workspaceId?: string | null;
}): Promise<PersistedCanonicalEntity> {
    const pool = getPool();
    const normalizedName = normalizeEntityName(opts.displayName);
    const entityId = generateEntityId(opts.displayName, opts.primaryDomain);
    const aliases = opts.aliases ?? [];
    const sameAs = opts.sameAs ?? [];
    const productNames = opts.productNames ?? [];
    const sourceEvidenceIds = opts.sourceEvidenceIds ?? [];
    const confidence = opts.confidence ?? 0.5;

    const definitionHash = computeDefinitionHash({
        entityId,
        displayName: opts.displayName,
        normalizedName,
        primaryDomain: opts.primaryDomain,
        entityType: opts.entityType,
        aliases,
    });

    return await executeTransaction(async (client: any) => {
        // Try to find existing by normalized name + domain
        const existing = await client.query(
            `SELECT * FROM canonical_entities
       WHERE normalized_name = $1 AND primary_domain = $2
       LIMIT 1`,
            [normalizedName, opts.primaryDomain],
        );

        if (existing.rows.length > 0) {
            // Merge aliases: add new ones, update counts on existing
            const existingRow = existing.rows[0];
            const existingAliases: EntityAlias[] = Array.isArray(existingRow.aliases) ? existingRow.aliases : [];
            const mergedAliases = mergeAliases(existingAliases, aliases);

            const updatedSameAs = [...new Set([
                ...(Array.isArray(existingRow.same_as) ? existingRow.same_as : []),
                ...sameAs,
            ])];

            const updatedProductNames = [...new Set([
                ...(Array.isArray(existingRow.product_names) ? existingRow.product_names : []),
                ...productNames,
            ])];

            const updatedEvidenceIds = [...new Set([
                ...(Array.isArray(existingRow.source_evidence_ids) ? existingRow.source_evidence_ids : []),
                ...sourceEvidenceIds,
            ])];

            const updatedHash = computeDefinitionHash({
                entityId: existingRow.entity_id,
                displayName: existingRow.display_name,
                normalizedName: existingRow.normalized_name,
                primaryDomain: existingRow.primary_domain,
                entityType: existingRow.entity_type,
                aliases: mergedAliases,
            });

            await client.query(
                `UPDATE canonical_entities
         SET aliases = $1::jsonb,
             same_as = $2::jsonb,
             product_names = $3::jsonb,
             source_evidence_ids = $4::jsonb,
             confidence = GREATEST(confidence, $5),
             definition_hash = $6,
             updated_at = NOW()
         WHERE normalized_name = $7 AND primary_domain = $8`,
                [
                    JSON.stringify(mergedAliases),
                    JSON.stringify(updatedSameAs),
                    JSON.stringify(updatedProductNames),
                    JSON.stringify(updatedEvidenceIds),
                    confidence,
                    updatedHash,
                    normalizedName,
                    opts.primaryDomain,
                ],
            );

            const updated = await client.query(
                `SELECT * FROM canonical_entities
         WHERE normalized_name = $1 AND primary_domain = $2`,
                [normalizedName, opts.primaryDomain],
            );
            return rowToEntity(updated.rows[0]);
        }

        // Insert new
        await client.query(
            `INSERT INTO canonical_entities (
        entity_id, workspace_id, display_name, normalized_name, primary_domain,
        entity_type, aliases, same_as, product_names, source_evidence_ids,
        confidence, definition_hash
      ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb, $11, $12)`,
            [
                entityId,
                opts.workspaceId ?? null,
                opts.displayName,
                normalizedName,
                opts.primaryDomain,
                opts.entityType,
                JSON.stringify(aliases),
                JSON.stringify(sameAs),
                JSON.stringify(productNames),
                JSON.stringify(sourceEvidenceIds),
                confidence,
                definitionHash,
            ],
        );

        const inserted = await client.query(
            `SELECT * FROM canonical_entities WHERE entity_id = $1`,
            [entityId],
        );
        return rowToEntity(inserted.rows[0]);
    });
}

/**
 * Resolve an entity by name + domain. Checks:
 * 1. Exact normalized match
 * 2. Alias match (JSONB search)
 * 3. Broken form match (e.g. "AI VIS" → "aivis")
 * Returns null if no match found.
 */
export async function resolveCanonicalEntity(opts: {
    name: string;
    domain: string;
    entityType?: CanonicalEntityType;
}): Promise<CanonicalResolutionResult | null> {
    const pool = getPool();
    const normalizedName = normalizeEntityName(opts.name);

    // 1. Exact normalized match
    const exact = await pool.query(
        `SELECT * FROM canonical_entities
     WHERE normalized_name = $1 AND primary_domain = $2`,
        [normalizedName, opts.domain],
    );
    if (exact.rows.length > 0) {
        return {
            action: 'matched',
            entity: rowToEntity(exact.rows[0]),
            method: 'exact_normalized',
            confidence: 1.0,
        };
    }

    // 2. Alias match — search inside JSONB aliases array for matching normalized form
    const aliasMatch = await pool.query(
        `SELECT * FROM canonical_entities
     WHERE primary_domain = $1
     AND EXISTS (
       SELECT 1 FROM jsonb_array_elements(aliases) AS alias
       WHERE alias->>'normalized' = $2
     )`,
        [opts.domain, normalizedName],
    );
    if (aliasMatch.rows.length > 0) {
        return {
            action: 'matched',
            entity: rowToEntity(aliasMatch.rows[0]),
            method: 'exact_alias',
            confidence: 0.95,
        };
    }

    // 3. Broken form match
    const brokenForms = detectBrokenForms(opts.name);
    for (const form of brokenForms) {
        const normalizedForm = normalizeEntityName(form);
        const brokenMatch = await pool.query(
            `SELECT * FROM canonical_entities
       WHERE normalized_name = $1 AND primary_domain = $2`,
            [normalizedForm, opts.domain],
        );
        if (brokenMatch.rows.length > 0) {
            return {
                action: 'matched',
                entity: rowToEntity(brokenMatch.rows[0]),
                method: 'broken_form',
                confidence: 0.9,
            };
        }
    }

    return null;
}

/**
 * Full resolve-or-create: try to find, then create if not found.
 */
export async function resolveOrCreateCanonicalEntity(opts: {
    name: string;
    domain: string;
    entityType: CanonicalEntityType;
    aliases?: EntityAlias[];
    sameAs?: string[];
    sourceEvidenceIds?: string[];
    workspaceId?: string | null;
}): Promise<CanonicalResolutionResult> {
    const existing = await resolveCanonicalEntity({
        name: opts.name,
        domain: opts.domain,
        entityType: opts.entityType,
    });

    if (existing) {
        // Add any new aliases from the current observation
        if (opts.aliases && opts.aliases.length > 0) {
            const entity = await upsertCanonicalEntity({
                displayName: existing.entity.displayName,
                primaryDomain: opts.domain,
                entityType: opts.entityType,
                aliases: opts.aliases,
                sameAs: opts.sameAs,
                sourceEvidenceIds: opts.sourceEvidenceIds,
                workspaceId: opts.workspaceId,
            });
            return { ...existing, entity };
        }
        return existing;
    }

    // Create new
    const entity = await upsertCanonicalEntity({
        displayName: opts.name,
        primaryDomain: opts.domain,
        entityType: opts.entityType,
        aliases: opts.aliases ?? [],
        sameAs: opts.sameAs ?? [],
        sourceEvidenceIds: opts.sourceEvidenceIds ?? [],
        workspaceId: opts.workspaceId,
    });

    return {
        action: 'created',
        entity,
        method: 'new',
        confidence: 0.5,
    };
}

/**
 * Get a canonical entity by ID.
 */
export async function getCanonicalEntity(entityId: string): Promise<PersistedCanonicalEntity | null> {
    const pool = getPool();
    const result = await pool.query(
        `SELECT * FROM canonical_entities WHERE entity_id = $1`,
        [entityId],
    );
    return result.rows.length > 0 ? rowToEntity(result.rows[0]) : null;
}

/**
 * List canonical entities for a workspace (or all if workspaceId is null).
 */
export async function listCanonicalEntities(opts: {
    workspaceId?: string | null;
    limit?: number;
    offset?: number;
} = {}): Promise<PersistedCanonicalEntity[]> {
    const pool = getPool();
    const limit = opts.limit ?? 50;
    const offset = opts.offset ?? 0;

    let query = `SELECT * FROM canonical_entities`;
    const params: any[] = [];

    if (opts.workspaceId) {
        query += ` WHERE workspace_id = $1`;
        params.push(opts.workspaceId);
    }

    query += ` ORDER BY updated_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(limit, offset);

    const result = await pool.query(query, params);
    return result.rows.map(rowToEntity);
}

/**
 * Dry-run backfill: scan existing entity records and report collisions.
 * Does NOT write — returns a collision report for review.
 */
export async function dryRunBackfill(opts: {
    workspaceId?: string | null;
} = {}): Promise<{
    totalScanned: number;
    wouldCreate: number;
    wouldMatch: number;
    collisions: Array<{
        incoming: string;
        existingEntityId: string;
        existingDisplayName: string;
        method: string;
    }>;
}> {
    const pool = getPool();

    // Scan entities table for records that should map to canonical_entities
    let entityQuery = `SELECT id, name, canonical_name, domain, entity_type FROM entities`;
    const params: any[] = [];
    if (opts.workspaceId) {
        entityQuery += ` WHERE domain = $1`;
        params.push(opts.workspaceId);
    }
    entityQuery += ` LIMIT 1000`;

    const entityRows = await pool.query(entityQuery, params);
    const collisions: any[] = [];
    let wouldCreate = 0;
    let wouldMatch = 0;

    for (const row of entityRows.rows) {
        const name = String(row.canonical_name || row.name || '');
        const domain = String(row.domain || '');
        if (!name || !domain) continue;

        const existing = await resolveCanonicalEntity({ name, domain });
        if (existing) {
            wouldMatch++;
            if (existing.method !== 'exact_normalized') {
                collisions.push({
                    incoming: name,
                    existingEntityId: existing.entity.entityId,
                    existingDisplayName: existing.entity.displayName,
                    method: existing.method,
                });
            }
        } else {
            wouldCreate++;
        }
    }

    return {
        totalScanned: entityRows.rows.length,
        wouldCreate,
        wouldMatch,
        collisions,
    };
}
