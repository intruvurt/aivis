# Crawl Budget Policy

Actor: PLATFORM OWNER
Status: Draft v1 (implementation-ready)

## Objective

Prevent runaway audit costs and recursion failures at enterprise scale while preserving audit trust.

This policy governs only budget controls for:

1. URL discovery
2. sampling selection
3. deep audit execution

## Non-Negotiable Separation

The platform owner must enforce separate budgets for each stage.

- Discovery budget is not analysis budget.
- Sampling cap is not site-size estimation.
- Deep-audit budget is bounded independently from discovery volume.

## Budget Model

### 1. Discovery Budget (cheap)

Controls:

- max sitemap documents traversed
- max sitemap recursion depth
- max discovered URLs per run
- max internal-link expansions per run

Suggested defaults:

- `AUDIT_SITEMAP_MAX_DOCUMENTS=25`
- `AUDIT_SITEMAP_MAX_DEPTH=4`
- `AUDIT_SITEMAP_MAX_URLS=10000`

### 2. Sampling Budget (deterministic, bounded)

Controls:

- per-tier sample cap (`pagesPerScan`)
- optional global safety cap (`AUDIT_MULTIPAGE_MAX`)
- explicit strategy tag

Policy:

- If `AUDIT_MULTIPAGE_MAX` is `off|none|unlimited`, tier cap applies directly.
- If numeric, effective sampling cap is `min(tier_cap, env_cap, explicit_request)`.

### 3. Deep Audit Budget (expensive)

Controls:

- pages fully audited per run
- model calls per page
- forensic module toggles by tier

Policy:

- Deep audit must only run on sampled pages.
- Never execute full forensic analysis for all discovered URLs.

## Tier Baseline Policy

Use canonical limits from `@aivis/shared-types` as source of truth for sampling limits.

Platform owner may apply temporary emergency caps during incidents but must emit an audit event for override usage.

## Required Telemetry Emission

Every run must emit:

```json
{
  "discovery": {
    "urls_discovered": 12481,
    "sitemap_urls": 9210,
    "internal_urls": 3271,
    "sitemap_documents_visited": 12,
    "sitemap_index_documents_visited": 3
  },
  "sampling": {
    "sampling_strategy": "weighted_priority",
    "audit_sampling_cap": 75,
    "pages_selected": 75,
    "coverage_ratio": 0.6
  },
  "analysis": {
    "pages_fully_audited": 75,
    "ai_models_used": 3,
    "evidence_rows": 428
  }
}
```

## Queue Protection Requirements

- Job-level idempotency key required.
- Runtime must reject recursive discovery loops and malformed sitemap trees.
- Queue backpressure must trigger graceful deferral, not partial-truth payloads.

## Acceptance Criteria

1. Sampling caps are configurable without changing discovered count semantics.
2. UI/API can always show discovered vs sampled vs audited as separate values.
3. No payload path implies `pages_selected == urls_discovered` unless truly equal.
4. Incident override of caps is logged with actor `platform_owner` and reason.
