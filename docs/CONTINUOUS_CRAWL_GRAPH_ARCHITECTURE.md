# Continuous Crawl Graph Architecture (Ingestion-to-Visibility Loop)

## Purpose

This design defines how AiVIS Cite Ledger keeps the visibility pipeline continuously fed so downstream engines (scheduled rescans, competitor autopilot, scorefix, and evidence generation) do not stall with zero candidates.

It is aligned with the canonical execution model where all visibility truth is derived from ledger-backed scan outputs.

## Problem Signal

A healthy runtime can still be operationally inert when logs repeatedly show candidate starvation in high-value loops (for example competitor autopilot cycles returning zero due rows).

## Design Objective

Replace one-off ingestion with a **continuous autonomous content graph expansion loop** while preserving deterministic evidence semantics:

- keep discovery continuous
- keep execution traceable to `scan_id`
- keep registry derived from immutable ledger rows

## Unified Seed Sources

Each cycle builds from multiple sources rather than a single queue origin:

- `sitemap` (deterministic domain baseline)
- `competitor` (tracked and auto-discovered competitive surface)
- `trend` (high-demand emerging topics)
- `external_api` (programmatic feeds)
- `ai_discovery` (model-suggested next targets)

All seeds must be normalized and deduplicated before scheduling.

## Continuous Expansion Model

Each URL/topic is represented as a graph node with provenance metadata:

- node type: page, competitor, trend, discovered
- depth from original seed
- parent edge(s)
- confidence/priority score
- last-seen + last-processed timestamps

Nodes can emit new nodes through:

1. extracted links
2. semantic adjacency
3. competitor overlap
4. trend/topic expansion

## Candidate Prioritization Layer

To prevent zero-candidate cycles, candidate generation and ranking become first-class:

- score by visibility opportunity gap
- score by competitor displacement risk
- score by trend momentum
- score by citation probability and extractability
- apply depth and freshness penalties

Output is a bounded priority queue consumed by workers.

## Pipeline Wiring (Canonical)

1. multi-source seeding
2. graph expansion and dedupe
3. candidate scoring/ranking
4. queue enqueue (crawl/analyze jobs)
5. analysis execution
6. citation resolution gate
7. immutable ledger commit
8. registry derivation
9. action generation + remediation outputs
10. feedback reinjection into graph state

## Runtime Safeguards

- hard cap per cycle (per user/workspace/tier)
- backpressure when worker lag crosses threshold
- invalid URL rejection via existing safety checks
- no registry mutation outside ledger derivation
- all generated actions must be reproducible from stored evidence

## Minimal Production Rollout Plan

### Phase 1 , Input Starvation Elimination

- startup bootstrap from sitemap + existing tracked pages
- periodic seed worker enqueues crawl jobs every interval
- log explicit starvation diagnostics when candidate set is empty

### Phase 2 , Competitor Self-Seeding

- auto-discover competitor domains/pages from overlap signals
- auto-create monitoring rows with tier-aware limits
- schedule immediate first-pass checks

### Phase 3 , Trend and AI Discovery

- inject trend-derived synthetic nodes
- use constrained AI discovery for additional candidate suggestions
- require provenance tags and confidence floors

### Phase 4 , Feedback Optimization

- reinforce paths producing citation-backed wins
- down-rank repeatedly uncited/low-yield paths
- preserve auditability with node-level lineage

## Observability Requirements

Log and track:

- candidates generated per source
- candidates dropped by validation/dedupe
- queue depth and lag
- scan throughput and success/failure rates
- cited vs uncited outcomes by source type
- competitor autopilot candidate counts over time

## Definition of Healthy State

The system is healthy when:

- candidate production remains non-zero over normal intervals
- priority queue is continuously replenished
- downstream workers sustain throughput without long idle periods
- ledger entries are continuously produced and registry updates follow from committed evidence

## Non-Negotiable Constraints

- ledger remains the only source of truth for visibility claims
- registry remains fully derived and read-only from ledger rows
- no automation path may emit unverifiable visibility assertions
- every generated output must trace back to scan lifecycle + stored evidence

