# Agent Memory Architecture

A bounded working-memory layer with relevance compression, archival recall, and
memory consolidation. This is a **cognitive storage layer**, not a traditional
chat history.

## Design

```
                    Agent Runtime
                         |
                         v
              ┌────────────────────┐
              │ Working Memory     │
              │ 0-72 hours         │
              │ High relevance     │
              └────────────────────┘
                         |
                         v
              Memory Consolidator
                         |
        ┌────────────────┼────────────────┐
        v                v                v
   Keep Active       Compress          Archive
   Current code      Summaries         Fragments
   Bugs              Decisions         Old context
   Tasks             Patterns          Evidence
```

## Components

| Module                   | Purpose                                                                                                                                                                           |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `activeMemoryStore.ts`   | 0-72h working memory. Stores current project state, decisions, bugs, blockers, file changes, architecture decisions, preferences. Decay-aware relevance score; expires after 72h. |
| `relevanceScorer.ts`     | Decay-aware relevance scoring: `importance + future usefulness + project relevance - staleness`.                                                                                  |
| `duplicateResolver.ts`   | Multi-factor duplicate detection (semantic + entity overlap + file refs + timestamps + scope + outcome), NOT text-similarity alone.                                               |
| `consolidationEngine.ts` | Periodic (e.g. every 6h): collect → find duplicates → score importance → compress → archive.                                                                                      |
| `archiveStore.ts`        | Compressed, searchable historical knowledge. Archives are never deleted; embedded for semantic retrieval.                                                                         |
| `memoryGraph.ts`         | Concept-attached associations (memory graph) for graph-based retrieval.                                                                                                           |
| `retrievalPlanner.ts`    | Never dumps all memory into context. Retrieves top relevant fragments + archives + graph context for a task.                                                                      |
| `conflictResolver.ts`    | Destructive memory matching: a new canonical memory supersedes outdated assumptions (marks old as `superseded`).                                                                  |

## Storage

- **Postgres** — `active_memories`, `memory_archives`, `memory_graph_nodes`,
  `memory_graph_edges`, `memory_events` (append-only audit trail).
- **pgvector** — `memory_archives.embedding` (1536-dim) for semantic retrieval.
- Migration: `server/src/migrations/044_agent_memory.sql`.

## Key Principles

1. **Bounded working memory** — active memories expire after 72h.
2. **Compressed archives** — never deleted, always recoverable.
3. **Multi-factor dedup** — not text similarity alone.
4. **Destructive matching** — new canonical facts supersede old assumptions.
5. **Codebase-aware** — memories attach to file refs / commit refs.
6. **Memory graph** — associations, not a flat list.
7. **Selective retrieval** — inject only necessary context.
8. **Token efficiency** — a 10-token outdated memory is worse than a 10k-token useful archive.

## Usage

```ts
import {
  createActiveMemory,
  retrieveForTask,
  formatRetrievalContext,
  runConsolidation,
} from "./memory/index.js";

// Record a memory
await createActiveMemory({
  scope: "audit_pipeline",
  memoryType: "bug",
  facts: [{ text: "notifications.reference_id incident fixed" }],
  entities: ["notifications", "reference_id"],
  fileRefs: ["server/src/services/postgresql.ts"],
  importance: 0.9,
  risk: 0.8,
});

// Retrieve context for a task
const result = await retrieveForTask({
  task: "fix upload flow SSE progress",
  scope: "upload_flow",
  entities: ["SSE", "upload"],
});
const context = formatRetrievalContext(result);

// Consolidate (run periodically)
await runConsolidation();
```
