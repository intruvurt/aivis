---
applyTo: >
  server/src/services/datasetPipeline.ts,
  server/src/controllers/dataset.controllers.ts,
  server/src/routes/datasetRoutes.ts,
  server/src/workers/datasetVisibilityWorker.ts,
  server/src/infra/queues/datasetVisibilityQueue.ts,
  @aivis/shared-types
---

# Dataset Visibility Contract, Enforcement Rules

## Non-negotiable invariants

Every function that writes a `dataset_entries` row **MUST** also produce one of:

- A `dataset_visibility` row (via `recordVisibilityObservation()`)
- A `dataset_citations` row (via `recordCitation()`)
- Or explicitly document WHY it cannot (e.g. ingest-only with no retrieval context yet)

## Required fields on every `DatasetEntry` mutation

When calling `INSERT INTO dataset_entries` or `UPDATE dataset_entries`, the following fields MUST be present or explicitly set to NULL with a comment explaining why:

| Field                     | Required condition                                                            |
| ------------------------- | ----------------------------------------------------------------------------- |
| `visibility_score`        | Set when retrieval_context is available                                       |
| `drift_index`             | Set at audit stage                                                            |
| `citation_probability`    | Set at ingest when retrieval_context is available; overwritten at audit stage |
| `last_visibility_update`  | Set any time visibility fields are written                                    |
| `prepub_visibility_score` | Set when a pre-publication simulation is executed                             |
| `retrieval_context`       | Set when a real-world query produced this entry                               |

## `rowToEntry()` contract

`rowToEntry()` in `datasetPipeline.ts` MUST map all new visibility columns:

- `visibility_score`, `drift_index`, `citation_probability`, `last_visibility_update`, `prepub_visibility_score`, `retrieval_context`
- Never return `undefined` for these, use `null` as the sentinel

## Pre-publication simulator contract

`recordPrePublicationSimulation()` MUST:

1. Persist one row to `visibility_simulations`
2. Backfill `dataset_entries.prepub_visibility_score`
3. Preserve the full simulator payload for replay/debug (`simulation_json`)

## `ingestEntry()` contract

`ingestEntry()` MUST accept an optional `retrievalContext` parameter:

```ts
retrievalContext?: {
  query: string;
  url: string;
  visibility_score: number;
  brag_confidence: number;
  model_id?: string;
}
```

When provided, it MUST:

1. Write `visibility_score`, `citation_probability` (preliminary), `retrieval_context` to the DB row
2. Call `recordVisibilityObservation()` after the INSERT
3. If `recordVisibilityObservation()` throws, the transaction MUST be rolled back and the `dataset_entries` INSERT must not be committed

## `auditEntry()` contract

`auditEntry()` MUST:

1. Compute `citation_hash = SHA-256(entryId + ":" + source_url + ":" + query)` where `:` is a fixed delimiter and each component MUST be URL-encoded before concatenation, deterministic and stable across re-runs
2. Write `visibility_score`, `drift_index`, `citation_probability` to the entry at audit time; `drift_index` MUST be computed from retrieval drift inputs as a normalized value in `[0,1]` (if required inputs are unavailable, set `drift_index = NULL` with an inline comment)
3. Insert into `dataset_citations` (idempotent via unique constraint on `citation_hash`); if the INSERT is a no-op due to duplicate `citation_hash`, `auditEntry()` MUST still overwrite `visibility_score`, `drift_index`, and `citation_probability` on the `dataset_entries` row

## Queue contract

Any code that triggers a visibility observation asynchronously MUST use `enqueueVisibilityObservation()` from `datasetVisibilityQueue.ts`. Direct `INSERT INTO dataset_visibility` outside of `recordVisibilityObservation()` is **forbidden**.

## `recordVisibilityObservation()` contract

`recordVisibilityObservation(entryId, userId, opts)` MUST:

1. Require `entryId`, `userId`, and `opts.observedAt`; `opts.observedAt` MUST be an ISO 8601 UTC string (e.g. `2024-01-01T00:00:00.000Z`), and passing any other type or format MUST throw a validation error before any DB write; reject missing required values
2. Write to `dataset_visibility` with `entry_id`, `user_id`, `observed_at`, `visibility_score`, `drift_index`, `citation_probability`, `status`, and `retrieval_context`
3. Be idempotent for duplicate observations at the same timestamp by upserting on (`entry_id`, `observed_at`) rather than inserting duplicate rows

## SSE streaming contract

`GET /api/dataset/visibility/stream` MUST:

- Push `event: heat` frames at max every 8 seconds
- Always send an initial frame immediately on connection
- Clean up `setInterval` on `req.on('close')`
- Never hold DB connections open across frames

## Security rules

- `POST /api/dataset/visibility/record` is gated by `X-Service-Key` header
- Never expose `user_id` from URL params, always derive from authenticated session or validated service payload
- All input to `recordVisibilityObservation()` MUST be sanitized (no raw user strings → SQL)
