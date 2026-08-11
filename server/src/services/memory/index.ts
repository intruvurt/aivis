/**
 * Agent memory architecture — public API.
 *
 * A bounded working-memory layer with relevance compression, archival recall,
 * and memory consolidation. Separates active operational memory (0-72h) from
 * historical knowledge storage (compressed archives), with a memory graph for
 * concept-attached associations.
 */
export * from './types.js';
export * from './activeMemoryStore.js';
export * from './archiveStore.js';
export * from './consolidationEngine.js';
export * from './conflictResolver.js';
export * from './duplicateResolver.js';
export * from './memoryGraph.js';
export * from './relevanceScorer.js';
export * from './retrievalPlanner.js';