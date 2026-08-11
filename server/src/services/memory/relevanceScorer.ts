/**
 * Relevance scoring for agent memory.
 *
 * Every memory receives a decay-aware relevance score:
 *
 *   Memory Value = importance + future usefulness + current project relevance - staleness
 *
 * Dimensions (each 0..1):
 *   - importance:      intrinsic significance of the fact
 *   - recency:         decays over time (halflife ~72h for active memory)
 *   - projectRelevance: how relevant to the current project/scope
 *   - reuseProbability: likelihood the fact will be needed again
 *   - risk:            how costly it is to forget (high-risk facts stay relevant)
 *
 * The combined score is a weighted sum with a staleness penalty.
 */
import type { ActiveMemory, ActiveMemoryInput, RelevanceScore } from './types.js';

export const ACTIVE_MEMORY_HALFLIFE_HOURS = 72;

const WEIGHTS = {
    importance: 0.3,
    projectRelevance: 0.25,
    reuseProbability: 0.2,
    recency: 0.15,
    risk: 0.1,
};

/** Exponential decay: 1.0 at t=0, 0.5 at halflife. */
export function recencyScore(ageHours: number, halflifeHours = ACTIVE_MEMORY_HALFLIFE_HOURS): number {
    if (ageHours <= 0) return 1;
    return Math.pow(0.5, ageHours / halflifeHours);
}

export function clamp01(n: number): number {
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(1, n));
}

/** Compute the combined relevance score from the five dimensions. */
export function combineRelevance(dims: Omit<RelevanceScore, 'combined'>): number {
    const combined =
        dims.importance * WEIGHTS.importance +
        dims.projectRelevance * WEIGHTS.projectRelevance +
        dims.reuseProbability * WEIGHTS.reuseProbability +
        dims.recency * WEIGHTS.recency +
        dims.risk * WEIGHTS.risk;
    return clamp01(combined);
}

/** Score a memory input at creation time (recency = 1.0). */
export function scoreMemoryInput(input: ActiveMemoryInput): RelevanceScore {
    const importance = clamp01(input.importance ?? 0.5);
    const projectRelevance = clamp01(input.projectRelevance ?? 0.5);
    const reuseProbability = clamp01(input.reuseProbability ?? 0.5);
    const risk = clamp01(input.risk ?? 0.5);
    const recency = 1.0;
    return {
        importance,
        projectRelevance,
        reuseProbability,
        risk,
        recency,
        combined: combineRelevance({ importance, projectRelevance, reuseProbability, risk, recency }),
    };
}

/** Re-score an existing memory based on its age and access history. */
export function rescoreMemory(memory: ActiveMemory, now = new Date()): RelevanceScore {
    const createdAt = new Date(memory.createdAt).getTime();
    const ageHours = Math.max(0, (now.getTime() - createdAt) / 3_600_000);
    const recency = recencyScore(ageHours);

    // Access boosts reuse probability slightly (recently-accessed facts are more
    // likely to be needed again).
    const accessBoost = Math.min(0.15, memory.accessCount * 0.03);
    const reuseProbability = clamp01(memory.reuseProbability + accessBoost);

    return {
        importance: clamp01(memory.importance),
        projectRelevance: clamp01(memory.projectRelevance),
        reuseProbability,
        risk: clamp01(memory.risk),
        recency,
        combined: combineRelevance({
            importance: clamp01(memory.importance),
            projectRelevance: clamp01(memory.projectRelevance),
            reuseProbability,
            risk: clamp01(memory.risk),
            recency,
        }),
    };
}

/** Whether a memory has expired (past its 72h window). */
export function isExpired(memory: ActiveMemory, now = new Date()): boolean {
    if (!memory.expiresAt) return false;
    return new Date(memory.expiresAt).getTime() <= now.getTime();
}