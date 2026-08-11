/**
 * Memory consolidation engine.
 *
 * Runs periodically (e.g. every 6 hours):
 *   1. Collect active memories
 *   2. Find duplicates
 *   3. Score importance
 *   4. Compress
 *   5. Archive
 *
 * Expired/low-value memories are compressed into archives (never deleted),
 * duplicates are merged, and the active store is pruned to bounded working
 * memory.
 */
import {
    listActiveMemories,
    findExpiredMemories,
    deleteActiveMemory,
    archiveActiveMemory,
    refreshAllScores,
} from './activeMemoryStore.js';
import { createArchive, compressMemories } from './archiveStore.js';
import { computeSimilarity } from './duplicateResolver.js';
import { rescoreMemory, isExpired } from './relevanceScorer.js';
import { recordMemoryEvent } from './db.js';
import type { ActiveMemory, ConsolidationResult } from './types.js';

export interface ConsolidationOptions {
    workspaceId?: string | null;
    userId?: string | null;
    /** Merge duplicates above this similarity threshold. */
    duplicateThreshold?: number;
    /** Archive memories below this value score (after rescoring). */
    archiveBelowScore?: number;
    /** Always archive expired memories. */
    archiveExpired?: boolean;
}

/**
 * Run one consolidation pass. Returns a summary of what was archived/merged.
 */
export async function runConsolidation(
    opts: ConsolidationOptions = {}
): Promise<ConsolidationResult> {
    const duplicateThreshold = opts.duplicateThreshold ?? 0.6;
    const archiveBelowScore = opts.archiveBelowScore ?? 0.25;
    const archiveExpired = opts.archiveExpired ?? true;

    // 1. Refresh decay-aware scores.
    await refreshAllScores();

    // 2. Collect active memories.
    const active = await listActiveMemories({ status: 'active', workspaceId: opts.workspaceId });

    // 3. Find duplicates and merge (keep the higher-value one).
    const merged = new Set<string>();
    const toDelete: string[] = [];
    for (let i = 0; i < active.length; i++) {
        if (merged.has(active[i].id)) continue;
        for (let j = i + 1; j < active.length; j++) {
            if (merged.has(active[j].id)) continue;
            const { similarity } = computeSimilarity(active[i], active[j]);
            if (similarity >= duplicateThreshold) {
                // Keep the higher-value memory, delete the lower.
                const [keep, drop] =
                    active[i].valueScore >= active[j].valueScore
                        ? [active[i], active[j]]
                        : [active[j], active[i]];
                merged.add(drop.id);
                toDelete.push(drop.id);
                await recordMemoryEvent('merged', {
                    keepId: keep.id,
                    dropId: drop.id,
                    similarity,
                });
            }
        }
    }

    // 4. Determine which memories to archive (expired or low-value).
    const now = new Date();
    const toArchive: ActiveMemory[] = [];
    for (const mem of active) {
        if (merged.has(mem.id)) continue;
        const expired = archiveExpired && isExpired(mem, now);
        const lowValue = rescoreMemory(mem, now).combined < archiveBelowScore;
        if (expired || lowValue) {
            toArchive.push(mem);
        }
    }

    // 5. Compress + archive in batches (group by scope).
    const archived: Awaited<ReturnType<typeof createArchive>>[] = [];
    const byScope = new Map<string, ActiveMemory[]>();
    for (const mem of toArchive) {
        const scope = mem.scope ?? 'general';
        if (!byScope.has(scope)) byScope.set(scope, []);
        byScope.get(scope)!.push(mem);
    }
    for (const [scope, group] of byScope) {
        const archive = await createArchive(group, {
            workspaceId: opts.workspaceId,
            userId: opts.userId,
            scope,
        });
        if (archive) archived.push(archive);
        // Mark source memories archived and remove from active store.
        for (const mem of group) {
            await archiveActiveMemory(mem.id);
            await deleteActiveMemory(mem.id);
        }
    }

    // 6. Delete merged duplicates.
    for (const id of toDelete) {
        await deleteActiveMemory(id);
    }

    return {
        archived: archived.filter((a): a is NonNullable<typeof a> => Boolean(a)),
        merged: toDelete.length,
        superseded: 0,
        expired: toArchive.length,
    };
}

/** Convenience: compress a single memory into an archive (used on demand). */
export async function archiveSingleMemory(
    memory: ActiveMemory,
    opts: { workspaceId?: string | null; userId?: string | null } = {}
): Promise<boolean> {
    const archive = await createArchive([memory], {
        workspaceId: opts.workspaceId,
        userId: opts.userId,
        scope: memory.scope,
    });
    if (archive) {
        await archiveActiveMemory(memory.id);
        await deleteActiveMemory(memory.id);
        return true;
    }
    return false;
}

/** Estimate the compressed token savings for a group of memories. */
export function estimateCompression(memories: ActiveMemory[]): {
    originalTokens: number;
    compressedTokens: number;
    savings: number;
} {
    const originalTokens = memories.reduce(
        (sum, m) =>
            sum +
            (m.facts ?? []).reduce(
                (s, f) => s + Math.ceil((typeof f === 'string' ? f : f.text).length / 4),
                0
            ),
        0
    );
    const { tokenEstimate } = compressMemories(memories);
    return {
        originalTokens,
        compressedTokens: tokenEstimate,
        savings: Math.max(0, originalTokens - tokenEstimate),
    };
}