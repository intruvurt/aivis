/**
 * Retrieval planner — never dump all memory into context.
 *
 * Given a current task, it:
 *   1. Queries active memory for top relevant fragments
 *   2. Searches archives for historical context
 *   3. Walks the memory graph for related concepts
 *   4. Injects only the necessary context
 *
 * The goal is a compressed intelligence layer: remember what matters, recover
 * what was important, and avoid polluting context with obsolete information.
 */
import { listActiveMemories, touchActiveMemory } from './activeMemoryStore.js';
import { searchArchives } from './archiveStore.js';
import { getRelatedLabels } from './memoryGraph.js';
import { rescoreMemory } from './relevanceScorer.js';
import type { RetrievalQuery, RetrievalResult } from './types.js';

export interface RetrievalOptions {
    workspaceId?: string | null;
    maxActive?: number;
    maxArchives?: number;
}

/**
 * Retrieve the most relevant memory context for a task. Returns active
 * memories (ranked by relevance), matching archives, and graph context.
 */
export async function retrieveForTask(
    query: RetrievalQuery,
    opts: RetrievalOptions = {}
): Promise<RetrievalResult> {
    const maxActive = opts.maxActive ?? 8;
    const maxArchives = opts.maxArchives ?? 5;

    // 1. Active memory: rank by relevance score, filter by scope/entities.
    const active = await listActiveMemories({
        status: 'active',
        scope: query.scope,
        workspaceId: opts.workspaceId,
        limit: 100,
    });

    const now = new Date();
    const scored = active
        .map((m) => ({ memory: m, score: rescoreMemory(m, now).combined }))
        .sort((a, b) => b.score - a.score);

    // Boost memories matching the task's entities/file refs.
    const boosted = scored.map(({ memory, score }) => {
        let s = score;
        if (query.entities?.length) {
            const overlap = memory.entities?.filter((e) => query.entities!.includes(e)).length ?? 0;
            s += overlap * 0.1;
        }
        if (query.fileRefs?.length) {
            const overlap = memory.fileRefs?.filter((f) => query.fileRefs!.includes(f)).length ?? 0;
            s += overlap * 0.1;
        }
        return { memory, score: s };
    });

    const topActive = boosted
        .sort((a, b) => b.score - a.score)
        .slice(0, maxActive)
        .map(({ memory }) => memory);

    // Touch accessed memories to boost their reuse probability.
    for (const mem of topActive) {
        void touchActiveMemory(mem.id);
    }

    // 2. Archive search for historical context.
    const archives = query.includeArchives === false
        ? []
        : await searchArchives(query.task, {
            workspaceId: opts.workspaceId,
            limit: maxArchives,
        });

    // 3. Graph context: related concepts from the task's entities/scope.
    const seeds = [...(query.entities ?? []), query.scope ?? ''].filter(Boolean);
    const graphContext = seeds.length
        ? await getRelatedLabels(seeds, { workspaceId: opts.workspaceId })
        : [];

    return {
        active: topActive,
        archives,
        graphContext,
    };
}

/**
 * Build a compact context string from retrieval results, suitable for
 * injection into a prompt without dumping raw memory.
 */
export function formatRetrievalContext(result: RetrievalResult, maxChars = 4000): string {
    const parts: string[] = [];

    if (result.active.length) {
        parts.push('## Active context');
        for (const mem of result.active) {
            const facts = (mem.facts ?? [])
                .map((f) => (typeof f === 'string' ? f : f.text))
                .join('; ');
            parts.push(`- [${mem.scope}] ${facts}`);
        }
    }

    if (result.archives.length) {
        parts.push('## Historical context');
        for (const arch of result.archives) {
            parts.push(`- [${arch.scope}] ${arch.summary.split('\n').slice(0, 3).join(' ')}`);
        }
    }

    if (result.graphContext.length) {
        parts.push(`## Related concepts: ${result.graphContext.join(', ')}`);
    }

    const joined = parts.join('\n');
    return joined.length > maxChars ? joined.slice(0, maxChars) + '…' : joined;
}