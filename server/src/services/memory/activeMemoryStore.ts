/**
 * Active memory store — the 0-72h working memory layer.
 *
 * Stores high-relevance operational memory (current project state, recent
 * decisions, active bugs, unresolved blockers, recent file changes, architecture
 * decisions, user preferences). Memories carry a decay-aware relevance score and
 * expire after 72h unless refreshed.
 */
import { randomUUID } from 'crypto';
import { memoryQuery, memoryQueryOne, recordMemoryEvent } from './db.js';
import { scoreMemoryInput, rescoreMemory, isExpired } from './relevanceScorer.js';
import { findDuplicates } from './duplicateResolver.js';
import type { ActiveMemory, ActiveMemoryInput, MemoryFact } from './types.js';

const DEFAULT_EXPIRY_HOURS = 72;

function rowToMemory(row: Record<string, unknown>): ActiveMemory {
    return {
        id: String(row.id),
        workspaceId: row.workspace_id ? String(row.workspace_id) : null,
        userId: row.user_id ? String(row.user_id) : null,
        scope: String(row.scope ?? 'general'),
        memoryType: (row.memory_type as ActiveMemory['memoryType']) ?? 'active',
        priority: Number(row.priority ?? 0.5),
        facts: Array.isArray(row.facts) ? (row.facts as MemoryFact[]) : [],
        entities: Array.isArray(row.entities) ? (row.entities as string[]) : [],
        fileRefs: Array.isArray(row.file_refs) ? (row.file_refs as string[]) : [],
        commitRef: row.commit_ref ? String(row.commit_ref) : null,
        confidence: Number(row.confidence ?? 0.5),
        status: (row.status as ActiveMemory['status']) ?? 'active',
        supersedes: row.supersedes ? String(row.supersedes) : null,
        supersededBy: row.superseded_by ? String(row.superseded_by) : null,
        importance: Number(row.importance ?? 0.5),
        recency: Number(row.recency ?? 1),
        projectRelevance: Number(row.project_relevance ?? 0.5),
        reuseProbability: Number(row.reuse_probability ?? 0.5),
        risk: Number(row.risk ?? 0.5),
        valueScore: Number(row.value_score ?? 0.5),
        expiresAt: String(row.expires_at),
        lastAccessedAt: row.last_accessed_at ? String(row.last_accessed_at) : null,
        accessCount: Number(row.access_count ?? 0),
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
    };
}

/**
 * Create an active memory. Runs duplicate detection first; if a strong duplicate
 * exists, it merges (returns the existing memory) rather than creating noise.
 */
export async function createActiveMemory(
    input: ActiveMemoryInput,
    opts: { workspaceId?: string | null; userId?: string | null } = {}
): Promise<ActiveMemory> {
    const score = scoreMemoryInput(input);
    const expiresInHours = input.expiresInHours ?? DEFAULT_EXPIRY_HOURS;

    // Duplicate detection against existing active memories in the same scope.
    const existing = await listActiveMemories({
        scope: input.scope ?? 'general',
        workspaceId: opts.workspaceId,
    });
    const dupes = findDuplicates(input, existing);
    if (dupes.length > 0 && dupes[0].similarity >= 0.6) {
        // Merge: refresh the existing memory with the new facts.
        const target = existing.find((m) => m.id === dupes[0].memoryId);
        if (target) {
            const merged = await mergeIntoMemory(target.id, input);
            await recordMemoryEvent('merged', {
                targetId: target.id,
                similarity: dupes[0].similarity,
                relationship: dupes[0].relationship,
            });
            return merged;
        }
    }

    const id = randomUUID();
    const rows = await memoryQuery(
        `INSERT INTO active_memories (
       id, workspace_id, user_id, scope, memory_type, priority, facts, entities,
       file_refs, commit_ref, confidence, status, importance, recency,
       project_relevance, reuse_probability, risk, value_score, expires_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'active',$12,$13,$14,$15,$16,$17,
       NOW() + ($18 || ' hours')::interval)
     RETURNING *`,
        [
            id,
            opts.workspaceId ?? null,
            opts.userId ?? null,
            input.scope ?? 'general',
            input.memoryType ?? 'active',
            input.priority ?? 0.5,
            JSON.stringify(input.facts),
            input.entities ?? [],
            input.fileRefs ?? [],
            input.commitRef ?? null,
            input.confidence ?? 0.5,
            score.importance,
            score.recency,
            score.projectRelevance,
            score.reuseProbability,
            score.risk,
            score.combined,
            expiresInHours,
        ]
    );

    const created = rows[0] ? rowToMemory(rows[0]) : await getActiveMemory(id);
    if (!created) {
        throw new Error(`Failed to create active memory ${id}`);
    }
    await recordMemoryEvent('created', { scope: input.scope ?? 'general' }, { memoryId: id });
    return created;
}

/** Merge new facts into an existing memory and refresh its score. */
export async function mergeIntoMemory(
    id: string,
    input: ActiveMemoryInput
): Promise<ActiveMemory> {
    const existing = await getActiveMemory(id);
    if (!existing) throw new Error(`Active memory ${id} not found`);

    const mergedFacts = [...existing.facts];
    const seen = new Set(mergedFacts.map((f) => (typeof f === 'string' ? f : f.text)));
    for (const fact of input.facts) {
        const text = typeof fact === 'string' ? fact : fact.text;
        if (!seen.has(text)) {
            mergedFacts.push(fact);
            seen.add(text);
        }
    }

    const entities = Array.from(new Set([...(existing.entities ?? []), ...(input.entities ?? [])]));
    const fileRefs = Array.from(new Set([...(existing.fileRefs ?? []), ...(input.fileRefs ?? [])]));
    const score = scoreMemoryInput({ ...input, facts: mergedFacts });

    const rows = await memoryQuery(
        `UPDATE active_memories SET
       facts = $2, entities = $3, file_refs = $4, confidence = $5,
       importance = $6, project_relevance = $7, reuse_probability = $8, risk = $9,
       value_score = $10, expires_at = NOW() + INTERVAL '72 hours', updated_at = NOW()
     WHERE id = $1 RETURNING *`,
        [
            id,
            JSON.stringify(mergedFacts),
            entities,
            fileRefs,
            input.confidence ?? existing.confidence,
            score.importance,
            score.projectRelevance,
            score.reuseProbability,
            score.risk,
            score.combined,
        ]
    );
    return rowToMemory(rows[0]);
}

/** Get a single active memory by id. */
export async function getActiveMemory(id: string): Promise<ActiveMemory | null> {
    const row = await memoryQueryOne(`SELECT * FROM active_memories WHERE id = $1`, [id]);
    return row ? rowToMemory(row) : null;
}

/** List active memories, optionally filtered by scope/status/workspace. */
export async function listActiveMemories(opts: {
    scope?: string;
    status?: string;
    workspaceId?: string | null;
    limit?: number;
} = {}): Promise<ActiveMemory[]> {
    const clauses: string[] = [];
    const values: unknown[] = [];
    if (opts.scope) {
        values.push(opts.scope);
        clauses.push(`scope = $${values.length}`);
    }
    if (opts.status) {
        values.push(opts.status);
        clauses.push(`status = $${values.length}`);
    }
    if (opts.workspaceId) {
        values.push(opts.workspaceId);
        clauses.push(`workspace_id = $${values.length}`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = opts.limit ?? 100;
    values.push(limit);
    const rows = await memoryQuery(
        `SELECT * FROM active_memories ${where} ORDER BY value_score DESC LIMIT $${values.length}`,
        values
    );
    return rows.map(rowToMemory);
}

/** Mark a memory as accessed (boosts reuse probability, refreshes recency). */
export async function touchActiveMemory(id: string): Promise<void> {
    await memoryQuery(
        `UPDATE active_memories SET
       access_count = access_count + 1,
       last_accessed_at = NOW(),
       updated_at = NOW()
     WHERE id = $1`,
        [id]
    );
}

/** Mark a memory as superseded by a newer canonical memory. */
export async function supersedeMemory(
    oldId: string,
    newId: string
): Promise<void> {
    await memoryQuery(
        `UPDATE active_memories SET status = 'superseded', superseded_by = $2, updated_at = NOW()
     WHERE id = $1`,
        [oldId, newId]
    );
    await recordMemoryEvent('superseded', { oldId, newId }, { memoryId: oldId });
}

/** Mark a memory as archived (moved to archive store). */
export async function archiveActiveMemory(id: string): Promise<void> {
    await memoryQuery(
        `UPDATE active_memories SET status = 'archived', updated_at = NOW() WHERE id = $1`,
        [id]
    );
}

/** Delete an active memory (used after consolidation). */
export async function deleteActiveMemory(id: string): Promise<void> {
    await memoryQuery(`DELETE FROM active_memories WHERE id = $1`, [id]);
}

/** Recompute value scores for all active memories (decay-aware). */
export async function refreshAllScores(now = new Date()): Promise<number> {
    const memories = await listActiveMemories({ status: 'active' });
    let updated = 0;
    for (const mem of memories) {
        const score = rescoreMemory(mem, now);
        await memoryQuery(
            `UPDATE active_memories SET
         recency = $2, reuse_probability = $3, value_score = $4, updated_at = NOW()
       WHERE id = $1`,
            [mem.id, score.recency, score.reuseProbability, score.combined]
        );
        updated++;
    }
    return updated;
}

/** Find expired active memories (candidates for consolidation/archival). */
export async function findExpiredMemories(now = new Date()): Promise<ActiveMemory[]> {
    const memories = await listActiveMemories({ status: 'active' });
    return memories.filter((m) => isExpired(m, now));
}