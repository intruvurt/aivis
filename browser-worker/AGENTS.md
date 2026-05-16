# Cloudflare Workers

STOP. Your knowledge of Cloudflare Workers APIs and limits may be outdated. Always retrieve current documentation before any Workers, KV, R2, D1, Durable Objects, Queues, Vectorize, AI, or Agents SDK task.

## Docs

- https://developers.cloudflare.com/workers/
- MCP: `https://docs.mcp.cloudflare.com/mcp`

For all limits and quotas, retrieve from the product's `/platform/limits/` page. eg. `/workers/platform/limits`

## Commands

| Command               | Purpose                   |
| --------------------- | ------------------------- |
| `npx wrangler dev`    | Local development         |
| `npx wrangler deploy` | Deploy to Cloudflare      |
| `npx wrangler types`  | Generate TypeScript types |

Run `wrangler types` after changing bindings in wrangler.jsonc.

## Node.js Compatibility

https://developers.cloudflare.com/workers/runtime-apis/nodejs/

## Errors

- **Error 1102** (CPU/Memory exceeded): Retrieve limits from `/workers/platform/limits/`
- **All errors**: https://developers.cloudflare.com/workers/observability/errors/

## Product Docs

Retrieve API references and limits from:
`/kv/` · `/r2/` · `/d1/` · `/durable-objects/` · `/queues/` · `/vectorize/` · `/workers-ai/` · `/agents/`

## Best Practices (conditional)

If the application uses Durable Objects or Workflows, refer to the relevant best practices:

- Durable Objects: https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/
- Workflows: https://developers.cloudflare.com/workflows/build/rules-of-workflows/

---

## AiVIS Cite Ledger Dataset Visibility — Visibility Worker Event Types

The `workers/visibility-worker/` processes Upstash Redis stream events from `aivis_stream`.

### Supported event types (as of v2.0.0)

| Event Type                 | Source                            | Purpose                                                                                                                                                                                                                     |
| -------------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLISHED`                | AiVIS Cite Ledger publish pipeline            | Runs 4-query visibility probe against entity URL; computes BRAG confidence + drift index; posts feedback to `aivis_feedback_stream`; POSTs to `/api/dataset/visibility/record` if `dataset_entry_id` + `user_id` in payload |
| `DATASET_VISIBILITY_PROBE` | Dataset pipeline or admin trigger | Explicit probe with required `dataset_entry_id` + `user_id`; always POSTs to AiVIS Cite Ledger API                                                                                                                                      |

### Event payload schema

```json
{
	"type": "DATASET_VISIBILITY_PROBE",
	"job_id": "<optional trace ID>",
	"payload": {
		"url": "https://entity-to-probe.com",
		"dataset_entry_id": "<UUID>",
		"user_id": "<UUID>",
		"vertical": "b2b_saas",
		"query": "<optional override query>"
	}
}
```

### Env vars (wrangler.jsonc / Cloudflare secrets)

| Var                        | Required | Purpose                                                |
| -------------------------- | -------- | ------------------------------------------------------ |
| `OPEN_ROUTER_API_KEY`      | Yes      | OpenRouter API key for AI probes                       |
| `OPEN_ROUTER_MODEL`        | No       | Model override (default: openai/gpt-4o-mini)           |
| `UPSTASH_REDIS_REST_URL`   | Yes      | Upstash stream URL                                     |
| `UPSTASH_REDIS_REST_TOKEN` | Yes      | Upstash auth token                                     |
| `STREAM_KEY`               | No       | Input stream key (default: `aivis_stream`)             |
| `OUTPUT_STREAM_KEY`        | No       | Feedback stream key (default: `aivis_feedback_stream`) |
| `VISIBILITY_STATE`         | Yes      | KV namespace binding for cursor + drift baselines      |
| `AIVIS_API_URL`            | No       | AiVIS Cite Ledger server base URL (enables direct API posting)     |
| `AIVIS_SERVICE_KEY`        | No       | Service key for `X-Service-Key` header                 |

### Drift detection

Each entity URL gets a KV baseline stored at `baseline:<entity_key>`.
Drift index (0–1) = 1 − Jaccard overlap between new response fingerprint and baseline.
Baseline is updated via exponential smoothing on every probe.

