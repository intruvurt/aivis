/**
 * Conflict resolver — destructive memory matching.
 *
 * A new memory can REPLACE old assumptions. When a new canonical fact
 * contradicts an existing one, the system must not keep both as equal truths.
 * It marks the old memory as `superseded` and the new one as `canonical`.
 *
 * This prevents agents from resurrecting outdated architecture.
 */
import { computeSimilarity } from './duplicateResolver.js';
import { supersedeMemory } from './activeMemoryStore.js';
import type { ActiveMemory, ActiveMemoryInput } from './types.js';

export interface ConflictResolution {
    resolved: boolean;
    supersededIds: string[];
    reason?: string;
}

/**
 * Detect whether a new memory contradicts existing active memories and, if so,
 * supersede them. Returns the ids of superseded memories.
 *
 * A conflict is declared when:
 *   - high semantic similarity (same topic)
 *   - AND a strong relationship signal (same_entity / supersedes)
 *   - AND the new memory has higher confidence or is explicitly marked canonical
 */
export async function resolveConflicts(
    candidate: ActiveMemoryInput,
    existing: ActiveMemory[],
    opts: { force?: boolean } = {}
): Promise<ConflictResolution> {
    const supersededIds: string[] = [];
    const candidateConfidence = candidate.confidence ?? 0.5;

    for (const mem of existing) {
        if (mem.status !== 'active') continue;
        const { similarity, relationship, signals } = computeSimilarity(candidate, mem);

        const isSupersedeRelationship =
            relationship === 'supersedes' || signals.includes('same_entity');
        const higherConfidence = candidateConfidence >= mem.confidence;
        const strongMatch = similarity >= 0.6;

        if (strongMatch && isSupersedeRelationship && (higherConfidence || opts.force)) {
            supersededIds.push(mem.id);
        }
    }

    return {
        resolved: supersededIds.length > 0,
        supersededIds,
        reason: supersededIds.length
            ? `New memory supersedes ${supersededIds.length} outdated assumption(s)`
            : undefined,
    };
}

/**
 * Apply a conflict resolution: supersede the old memories. The caller is
 * responsible for creating the new canonical memory first (to get its id).
 */
export async function applyConflictResolution(
    resolution: ConflictResolution,
    newMemoryId: string
): Promise<void> {
    for (const oldId of resolution.supersededIds) {
        await supersedeMemory(oldId, newMemoryId);
    }
}