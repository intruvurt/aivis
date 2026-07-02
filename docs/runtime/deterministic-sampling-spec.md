# Deterministic Sampling Spec

Actor: AGENT RUNTIME
Status: Draft v1 (implementation-ready)

## Objective

Select a bounded, reproducible page set for expensive deep audits.

## Inputs

- `target_url`
- `tier`
- `explicit_pages_per_scan` (optional)
- discovered targets from discovery stage
- canonical tier limits from `@aivis/shared-types`

## Effective Sampling Cap

`effective_sampling_cap = min(requested_cap, env_cap_if_numeric)`

Where:

- `requested_cap` = `explicit_pages_per_scan` if valid, else tier `pagesPerScan`
- `env_cap_if_numeric` = `AUDIT_MULTIPAGE_MAX`
- if `AUDIT_MULTIPAGE_MAX` is `off|none|unlimited|""`, do not apply global cap

## Ranking Strategy (weighted_priority)

Compute deterministic score per candidate path:

1. Route class priority (home/about/product/pricing/faq/docs/blog/etc.)
2. Depth penalty (shallower preferred)
3. Source weighting (core/discovery/sitemap)
4. Stable lexical tie-breaker (`path.localeCompare`)

Sort by:

1. score descending
2. path ascending

Take first N where N = effective sampling cap.

## Determinism Guarantees

- Same input set must produce identical selected set.
- No random selection in v1.
- Tie-breakers must be stable and explicit.

## Required Runtime Output

```json
{
  "sampling": {
    "strategy": "weighted_priority",
    "audit_sampling_cap": 75,
    "discovered_target_count": 12481,
    "selected_target_count": 75,
    "selected_targets": [{ "path": "/", "source": "core", "priority": 1000 }]
  }
}
```

## Failure Handling

- If no targets discovered, fallback to `/` and report degraded discovery status.
- If sitemap fetch fails, continue using core/discovery paths with telemetry flags.
- Never return a partial schema shape.

## Acceptance Criteria

1. Sampling output is deterministic across re-runs with identical inputs.
2. Selected count is always `<= audit_sampling_cap`.
3. `discovered_target_count` is emitted even when sampling cap is small.
4. Sampling strategy tag is present in all multipage audit payloads.
