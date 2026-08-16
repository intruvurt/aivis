/**
 * Memory archive store — compressed, searchable historical knowledge.
 *
 * Archives are NOT deleted. Instead, active memories are compressed into a
 * summary with entity/reference/file metadata and an embedding for semantic
 * retrieval. The archive becomes a searchable index.
 */
import { randomUUID } from 'crypto';
import { memoryQuery, memoryQueryOne, recordMemoryEvent } from './db.js';
import { embedText } from '../embeddingService.js';
import type { MemoryArchive, ActiveMemory } from './types.js';

function rowToArchive(row: Record<string, unknown>): MemoryArchive {
    return {
        id: String(row.id),
        workspaceId: row.workspace_id ? String(row.workspace_id) : null,
        userId: row.user_id ? String(row.user_id) : null,
        scope: String(row.scope ?? 'general'),
        summary: String(row.summary ?? ''),
        entities: Array.isArray(row.entities) ? (row.entities as string[]) : [],
        references: Array.isArray(row.references) ? (row.references as string[]) : [],
        fileRefs: Array.isArray(row.file_refs) ? (row.file_refs as string[]) : [],
        recoverable: Boolean(row.recoverable),
        sourceMemoryIds: Array.isArray(row.source_memory_ids)
            ? (row.source_memory_ids as string[])
            : [],
        embedding: Array.isArray(row.embedding) ? (row.embedding as number[]) : null,
        tokenEstimate: Number(row.token_estimate ?? 0),
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
    };
}

/** Estimate token count from text (rough: ~4 chars/token). */
export function estimateTokens(text: string): number {
    return Math.ceil(String(text || '').length / 4);
}

/** Compress a set of active memories into a single archive summary. */
export function compressMemories(memories: ActiveMemory[]): {
    summary: string;
    entities: string[];
    references: string[];
    fileRefs: string[];
    tokenEstimate: number;
} {
    const entities = Array.from(new Set(memories.flatMap((m) => m.entities ?? [])));
    const fileRefs = Array.from(new Set(memories.flatMap((m) => m.fileRefs ?? [])));
    const references = memories
        .map((m) => m.commitRef)
        .filter((r): r is string => Boolean(r));

    // Build a concise summary from the highest-value facts.
    const sorted = [...memories].sort((a, b) => b.valueScore - a.valueScore);
    const factLines: string[] = [];
    for (const mem of sorted.slice(0, 8)) {
        for (const fact of mem.facts ?? []) {
            const text = typeof fact === 'string' ? fact : fact.text;
            if (text) factLines.push(`- ${text}`);
        }
    }
    const summary = factLines.join('\n') || 'Consolidated memory archive.';
    const tokenEstimate = estimateTokens(summary);

    return { summary, entities, references, fileRefs, tokenEstimate };
}

/**
 * Create an archive from a set of active memories. Embeds the summary for
 * semantic retrieval. Returns null if the DB is unavailable.
 */
export async function createArchive(
    memories: ActiveMemory[],
    opts: { workspaceId?: string | null; userId?: string | null; scope?: string } = {}
): Promise<MemoryArchive | null> {
    if (memories.length === 0) return null;
    const { summary, entities, references, fileRefs, tokenEstimate } = compressMemories(memories);

    let embedding: number[] | null = null;
    try {
        const res = await embedText(summary);
        embedding = res.embedding;
    } catch {
        // Embedding is best-effort; archive still works without it.
    }

    const id = randomUUID();
    const sourceIds = memories.map((m) => m.id);
    const rows = await memoryQuery(
        `INSERT INTO memory_archives (
       id, workspace_id, user_id, scope, summary, entities, "references", file_refs,
       recoverable, source_memory_ids, embedding, token_estimate
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,TRUE,$9,$10,$11)
     RETURNING *`,
        [
            id,
            opts.workspaceId ?? null,
            opts.userId ?? null,
            opts.scope ?? memories[0]?.scope ?? 'general',
            summary,
            entities,
            references,
            fileRefs,
            sourceIds,
            embedding ? JSON.stringify(embedding) : null,
            tokenEstimate,
        ]
    );

    const archive = rows[0] ? rowToArchive(rows[0]) : null;
    if (archive) {
        await recordMemoryEvent('archived', { sourceCount: memories.length }, { archiveId: id });
    }
    return archive;
}

/** Get an archive by id. */
export async function getArchive(id: string): Promise<MemoryArchive | null> {
    const row = await memoryQueryOne(`SELECT * FROM memory_archives WHERE id = $1`, [id]);
    return row ? rowToArchive(row) : null;
}

/** List archives, optionally filtered by scope. */
export async function listArchives(opts: {
    scope?: string;
    workspaceId?: string | null;
    limit?: number;
} = {}): Promise<MemoryArchive[]> {
    const clauses: string[] = [];
    const values: unknown[] = [];
    if (opts.scope) {
        values.push(opts.scope);
        clauses.push(`scope = $${values.length}`);
    }
    if (opts.workspaceId) {
        values.push(opts.workspaceId);
        clauses.push(`workspace_id = $${values.length}`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = opts.limit ?? 50;
    values.push(limit);
    const rows = await memoryQuery(
        `SELECT * FROM memory_archives ${where} ORDER BY created_at DESC LIMIT $${values.length}`,
        values
    );
    return rows.map(rowToArchive);
}

/**
 * Semantic search over archives using pgvector cosine similarity.
 * Falls back to keyword search when no embedding is available.
 */
export async function searchArchives(
    query: string,
    opts: { workspaceId?: string | null; limit?: number } = {}
): Promise<MemoryArchive[]> {
    const limit = opts.limit ?? 10;

    // Try semantic search first.
    try {
        const res = await embedText(query);
        if (res.embedding && res.embedding.length > 0) {
            const vec = JSON.stringify(res.embedding);
            const rows = await memoryQuery(
                `SELECT *, embedding <=> $1::vector AS distance
         FROM memory_archives
         WHERE embedding IS NOT NULL
         ORDER BY embedding <=> $1::vector
         LIMIT $2`,
                [vec, limit]
            );
            if (rows.length > 0) return rows.map(rowToArchive);
        }
    } catch {
        // Fall through to keyword search.
    }

    // Keyword fallback.
    const rows = await memoryQuery(
        `SELECT * FROM memory_archives
     WHERE summary ILIKE $1 OR $2::text[] && entities
     ORDER BY created_at DESC LIMIT $3`,
        [`%${query}%`, [query], limit]
    );
    return rows.map(rowToArchive);
}