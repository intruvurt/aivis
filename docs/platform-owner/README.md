# Platform Owner Documentation

Audience: Internal AiVIS Cite Ledger operators (infrastructure, SRE, security, billing, governance).

## Scope

This documentation tree defines platform-owner responsibilities only:

- multi-tenant infrastructure and tenancy isolation
- queue controls, worker concurrency, and global backpressure
- crawl budget policy by tier and by domain class
- telemetry integrity, audit lineage, and reproducibility policy
- cost governance across discovery, sampling, and deep analysis
- security, compliance, and incident controls

## Non-Scope

Do not place workspace-member UX behavior here.
Do not place runtime implementation details that belong in runtime runbooks.

## Required System Separation

At scale, platform-owner policy must enforce a 3-layer audit model:

1. URL Discovery (cheap, broad, non-LLM)
2. Deterministic Sampling (bounded expensive selection)
3. Deep Audit (forensic evidence + AI analysis)

## Required Telemetry Contract

Platform-level telemetry must expose each layer separately:

- urls_discovered
- pages_sampled
- pages_fully_audited
- sampling_strategy
- coverage_ratio
- crawl_depth
- sitemap_urls
- internal_urls

A sampling cap must never be interpreted as total discovered site size.

## Recommended Documents In This Folder

- crawl-budget-policy.md
- queue-protection-and-backpressure.md
- telemetry-integrity-contract.md
- cost-governance.md
- incident-runbook-audit-pipeline.md

## Implemented Specs

- [crawl-budget-policy.md](./crawl-budget-policy.md)

