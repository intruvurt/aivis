# Runtime Documentation

Audience: Agent runtime maintainers (workers, schedulers, automations).

## Scope

This documentation tree defines agent-runtime responsibilities:

- job claim, dedupe, retries, and dead-letter behavior
- discovery execution and recursion limits
- deterministic sampling implementation
- deep audit execution contracts and stage transitions
- telemetry emission contracts and artifact snapshots
- state machine guarantees and failure handling

## Runtime Responsibility Model

Runtime components must implement the 3-stage execution graph:

1. Discovery actor path
   - enumerate URLs (sitemap + internal paths)
   - classify candidate URLs
2. Sampling actor path
   - rank and select with deterministic strategy
   - enforce explicit sampling cap
3. Analysis actor path
   - execute expensive forensic checks only on sampled URLs

## Required Telemetry Fields

Runtime emission must include these fields in payload/artifact contracts:

- discovered_target_count
- selected_target_count
- audit_sampling_cap
- sitemap_candidate_count
- sitemap_selected_count
- pages_checked
- pages_fully_audited

## Guardrails

- prevent recursive sitemap loops
- enforce max sitemap documents and max traversal depth
- separate discovery budgets from deep analysis budgets
- never collapse discovered counts into sampled counts

## Recommended Documents In This Folder

- audit-worker-state-machine.md
- sitemap-recursion-guardrails.md
- deterministic-sampling-spec.md
- telemetry-schema-contract.md
- retry-idempotency-and-dlq.md

## Implemented Specs

- [deterministic-sampling-spec.md](./deterministic-sampling-spec.md)
- [telemetry-schema-contract.md](./telemetry-schema-contract.md)

## Contract Artifacts

- [schemas/audit-telemetry-1.0.0.schema.json](./schemas/audit-telemetry-1.0.0.schema.json)
- [schemas/audit-telemetry.example.json](./schemas/audit-telemetry.example.json)
