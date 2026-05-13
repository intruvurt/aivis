# Telemetry Schema Contract

Actor: AGENT RUNTIME
Status: Draft v1 (implementation-ready)

## Objective

Define canonical telemetry fields that separate discovery, sampling, and analysis counts.

## Contract Version

- `audit_telemetry_contract_version`: `1.0.0`

## Required Envelope

```json
{
  "audit_telemetry_contract_version": "1.0.0",
  "discovery": {},
  "sampling": {},
  "analysis": {}
}
```

## Discovery Object (required)

```json
{
  "urls_discovered": 12481,
  "sitemap_candidate_count": 9210,
  "sitemap_selected_count": 61,
  "sitemap_documents_visited": 12,
  "sitemap_index_documents_visited": 3
}
```

Rules:

- `urls_discovered` = unique discovered targets before sampling.
- `sitemap_candidate_count` = unique URLs obtained from sitemap traversal.
- document counts include recursive index traversal.

## Sampling Object (required)

```json
{
  "sampling_strategy": "weighted_priority",
  "audit_sampling_cap": 75,
  "selected_target_count": 75,
  "coverage_ratio": 0.6
}
```

Rules:

- `selected_target_count <= audit_sampling_cap`
- `coverage_ratio` semantics must be documented in workspace docs.

## Analysis Object (required)

```json
{
  "pages_checked": 75,
  "pages_fully_audited": 75,
  "evidence_rows": 428,
  "rule_count": 32,
  "ai_models_used": 3
}
```

Rules:

- `pages_fully_audited` counts deep-analysis completions only.
- `pages_checked` may include lightweight diff checks.

## Mapping to Current Runtime Fields

Current payload field names in `multipage_audit` are accepted if they map cleanly:

- `site_discovery_count` -> `discovery.urls_discovered`
- `sitemap_candidate_count` -> `discovery.sitemap_candidate_count`
- `sitemap_documents_visited` -> `discovery.sitemap_documents_visited`
- `sitemap_index_documents_visited` -> `discovery.sitemap_index_documents_visited`
- `audit_sampling_cap` -> `sampling.audit_sampling_cap`
- `selected_target_count` -> `sampling.selected_target_count`
- `pages_checked` -> `analysis.pages_checked`

## Validation Requirements

- Runtime must emit all required objects, even when values are 0.
- Null/missing fields fail contract validation.
- Contract violations must create an internal warning event with actor `agent_runtime`.

## Acceptance Criteria

1. Telemetry can be consumed without guessing sampled vs discovered counts.
2. Contract supports enterprise audits where discovered >> sampled.
3. Contract remains backward-compatible via explicit mapping section.

## Schema Artifacts

- JSON Schema: [schemas/audit-telemetry-1.0.0.schema.json](./schemas/audit-telemetry-1.0.0.schema.json)
- Example payload: [schemas/audit-telemetry.example.json](./schemas/audit-telemetry.example.json)

## PR Checklist Template

- Runtime telemetry checklist is available in [.github/pull_request_template.md](../../.github/pull_request_template.md).
