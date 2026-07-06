# AiVIS Cite Ledger 2026 Product Spec

## 1) Product North Star

AiVIS is a deterministic AI visibility engine, not a reporting dashboard. The product must answer 4 questions in one workflow:

1. Why am I cited or not cited?
2. How is this changing over time?
3. What should I fix first for maximum citation lift?
4. Where exactly do competitors outperform me, and how do I close that gap?

All outputs must remain evidence-linked to citation ledger records or explicitly flagged as missing evidence.

## 2) Core User Outcomes

### Outcome A: Instant Detection

- User pastes URL and optional entity.
- User gets BRAG overall score + 7-dimension breakdown.
- User gets BRAG overall score + 10-dimension (avs-v3) breakdown.
- User gets top reasons for citation failure and top quick-win fixes.

### Outcome B: Continuous Monitoring

- Scheduled rescans (daily/weekly).
- Alerting on visibility drops, competitor jumps, and model behavior shifts.
- Historical trend analysis with model update event markers.

### Outcome C: Competitive Hardening

- Side-by-side competitor benchmarking.
- Gap analysis by query/topic/model.
- Beat This Competitor plan with projected uplift.

## 3) Experience Design Principles

### Gap -> Evidence -> Fix (mandatory)

- Gap: clearly state what is missing.
- Evidence: show citations, excerpts, model/platform, confidence.
- Fix: show prioritized action with effort, projected impact, and dependencies.

### Progressive Disclosure

- Layer 1: executive summary (score, SoV, top 3 actions).
- Layer 2: model/platform comparison and trends.
- Layer 3: query-level forensic evidence and page-level remediation.

### Trust by Determinism

- Every card includes scan_id, timestamp, source platform, and confidence.
- Every chart has drill-down to ledger evidence rows.

## 4) End-to-End User Flows

### Flow 1: Zero-Friction Onboarding (first 2 minutes)

1. Paste URL.
2. AiVIS auto-discovers up to 3 competitors from SERP + citation overlap.
3. User confirms or adds competitors (up to 10).
4. Instant run begins.
5. User sees summary: BRAG, SoV, top gaps, top fixes.

### Flow 2: Competitive Teardown

1. User selects a competitor in comparison matrix.
2. User views per-platform gap (ChatGPT, Perplexity, Claude, Gemini, Google AI Overviews).
3. User opens query clusters where competitor wins.
4. User reviews top winning competitor pages with excerpts and structural signals.
5. User starts Beat This Competitor wizard.

### Flow 3: Monitoring and Alerts

1. User configures cadence and thresholds.
2. AiVIS runs scheduled audits.
3. AiVIS alerts: drop/rise anomalies, competitor surge, model-specific regressions.
4. User opens incident timeline and applies recommended hardening pack.

### Flow 4: Hardening and Revalidation

1. User applies quick wins (manual or auto-fix).
2. AiVIS runs re-audit.
3. Before/after delta shown by score and SoV.
4. Report export to PDF/CSV/Notion.

## 5) Detection, Monitoring, Hardening, Benchmarking Feature Set

### A) Detection Engine

- Deep page crawl + entity extraction.
- Query generation by intent cluster.
- Model-specific simulation and citation verification.
- BRAG scoring (overall + 10 dimensions, avs-v3).

### B) Monitoring Engine

- Scheduled recrawl and re-simulation.
- Trend lines by model/platform.
- Event overlay (known model updates, content releases, schema deploys).

### C) Hardening Engine

- Prioritized remediation graph.
- Effort x impact scoring.
- Auto-Harden for eligible fixes.
- Before/after impact simulation.

### D) Competitor Benchmarking Engine (core)

- Up to 10 competitors.
- Real-time and historical side-by-side BRAG.
- SoV metrics:
  - Citation frequency share
  - Mention rate share
  - Authoritative source share
- Platform heatmaps:
  - Example: domain A appears in 42% vs competitor B 78% in Perplexity answers
- Sentiment + representation quality comparison.
- Topic and query gap map.
- Citation pattern and authority benchmark against winners.

## 6) Visual System and Component Blueprint

### Primary Screens

#### 1. Instant Audit Screen

- URL input hero.
- Fast precheck (crawlability, schema presence, canonical health).
- Live stage theater.

#### 2. Visibility Command Center

- KPI strip:
  - BRAG overall
  - SoV (overall)
  - Competitor gap index
  - Momentum (7d/30d)
- Competitor selector tabs + matrix toggle.

#### 3. Competitor Intelligence Screen

- Comparison matrix table (you + up to 10 competitors).
- Radar chart for 10 BRAG dimensions (avs-v3).
- Stacked SoV bars by platform.
- Platform heatmap grid.
- Winning pages panel with excerpts and reasons.

#### 4. Gap Forensics Screen

- Query cluster explorer.
- Topic gaps where competitor cited and you are absent.
- Evidence cards with model and source snippets.

#### 5. Hardening Planner Screen

- Beat This Competitor mode.
- Impact simulator sliders.
- Action roadmap grouped into quick, medium, structural.

#### 6. Monitoring Timeline Screen

- Trend lines for score and SoV.
- Event markers for content deploys and model updates.
- Alert feed with severity and root-cause links.

### Reusable UI Components

- CompetitorSelector (tabs + search + pin)
- BRAGRadarChart (10 dimensions)
- SoVStackedBar
- PlatformHeatmap
- TrendTimelineWithEvents
- GapCard (Gap, Evidence, Fix)
- WinningPageCard (excerpt, structure signals, citation density)
- ImpactSimulatorPanel
- HardeningWizard
- AlertRail
- ExportPanel

## 7) Interaction and Visual Hierarchy

### Hierarchy Rules

- Top-level decisions in first viewport:
  - Are we winning or losing?
  - Where?
  - Why?
  - What to do now?
- Use color semantics:
  - Green: defend
  - Amber: monitor
  - Red: urgent hardening
- Keep evidence one click away from every metric.

### Key Interaction Patterns

- Hover chart segment -> evidence preview tooltip.
- Click segment -> filtered forensic table.
- Compare mode toggle:
  - vs Top Competitor
  - vs Category Average
  - vs Last Month Self
- Wizard mode for guided execution:
  - choose target competitor
  - choose target model/platform
  - pick hardening pack
  - confirm projected impact

## 8) Benchmarking Data Pipeline Architecture

### 8.1 Ingestion and Expansion

- Inputs: primary domain, optional seed entities, competitor list.
- Auto-competitor discovery:
  - SERP overlap
  - citation co-occurrence
  - topic overlap graph
- Competitor normalization:
  - canonical domain mapping
  - brand alias resolution

### 8.2 Probe and Evidence Collection

- Generate query sets by cluster:
  - transactional
  - informational
  - comparative
  - troubleshooting
- Execute per platform/model:
  - ChatGPT
  - Perplexity
  - Claude
  - Gemini
  - Google AI Overviews
- Collect:
  - mention presence
  - citation URL/domain
  - context snippet
  - sentiment/accuracy score
  - confidence

### 8.3 Ledger Commit and Derivation

- Store immutable citation rows with scan_id and competitor_domain.
- Derive benchmark aggregates only from ledger rows:
  - SoV by platform
  - BRAG dimension deltas
  - authority share
  - trend deltas

### 8.4 Insight Generation

- Detect gaps:
  - cited competitor / uncited user pairs
  - high-confidence missed query clusters
- Detect win patterns:
  - schema usage
  - answer block formats
  - citation density and source authority
- Generate Beat This Competitor action graph.

### 8.5 Monitoring and Alerting

- Scheduled jobs with drift detection.
- Alert triggers:
  - SoV drop threshold
  - competitor surge threshold
  - dimension regression threshold
- Alert payload includes direct evidence links and fix packs.

## 9) Data Contracts (MVP)

### 9.1 Core Benchmark Entities

- competitor_set
- competitor_domain
- benchmark_scan
- benchmark_metric_snapshot
- platform_presence_fact
- query_gap_fact
- winning_page_fact
- alert_event

### 9.2 API Surface (proposed)

- POST /api/v1/benchmark/init
- POST /api/v1/benchmark/:scanId/competitors
- GET /api/v1/benchmark/:scanId/summary
- GET /api/v1/benchmark/:scanId/platform-heatmap
- GET /api/v1/benchmark/:scanId/sov
- GET /api/v1/benchmark/:scanId/gaps
- GET /api/v1/benchmark/:scanId/winning-pages
- GET /api/v1/benchmark/:scanId/timeline
- POST /api/v1/benchmark/:scanId/beat-competitor-plan
- POST /api/v1/benchmark/:scanId/simulate-impact

## 10) Beat This Competitor Mode (differentiator)

### Inputs

- Target competitor
- Target platform/model
- Target timeframe
- Constraints (team capacity, allowed auto-fix types)

### Outputs

- Ranked fix stack with expected uplift and confidence.
- Impact forecast:
  - score delta
  - SoV delta
  - citation gap closure percentage
- Quick launch options:
  - apply auto-fixes
  - open PR pack
  - schedule re-audit

## 11) Export and Collaboration

- PDF executive report (board-friendly).
- CSV detailed evidence export.
- Notion export for operations workflows.
- Shared workspace views with role-based permissions.
- Snapshot links with immutable scan references.

## 12) Quality and Reliability Targets

- Lighthouse >= 95 on critical pages.
- WCAG AA accessibility baseline.
- p95 initial summary load <= 2.5s after data availability.
- Deterministic scoring for same evidence set.
- Security:
  - strict URL validation
  - server-side key isolation
  - least privilege service access

## 13) Delivery Plan

### Phase 1 (2-3 weeks): Benchmarking MVP

- Competitor onboarding (auto + manual up to 10).
- Side-by-side BRAG + SoV.
- Platform heatmap.
- Basic gap cards.

### Phase 2 (3-4 weeks): Forensics + Beat Mode

- Winning page extraction.
- Citation pattern decomposition.
- Beat This Competitor planner.
- Impact simulator v1.

### Phase 3 (2-3 weeks): Monitoring and Alerts

- Scheduled benchmarks.
- Trend timeline + event markers.
- Alert center and notifications.

### Phase 4 (2 weeks): Harden + Export + Team Ops

- Auto-Harden packs.
- Report exports.
- Team dashboard workflows.

## 14) Immediate Build Tasks (next sprint)

### Frontend

1. Add CompetitorComparisonMatrix component.
2. Add BRAGRadarChart and PlatformHeatmap components.
3. Add SoVStackedBar and TrendTimelineWithEvents components.
4. Add BeatCompetitorWizard and ImpactSimulatorPanel.

### Backend

1. Add benchmark routes and validators.
2. Add competitor discovery service.
3. Add benchmark aggregation service from ledger facts.
4. Add alert rule engine and scheduler hooks.

### Data

1. Add benchmark scan and metric snapshot tables.
2. Add platform presence and query gap fact tables.
3. Add event marker table for timeline overlays.

This spec is implementation-ready and aligned to AiVIS evidence-first architecture.
