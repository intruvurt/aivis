# Citation Readiness Engine Audit

Commit `95f749af`. Code review plus unit and real-Postgres tests. No live provider calls were possible.

## Citation integrity matrix

| Capability | Implementation | Persistence | Verification | Status |
|---|---|---|---|---|
| Citation discovery | `citationTester.ts` (legacy, OpenRouter web search + Bing/Brave/Wiki/Yahoo); `auditCitationMeasurement.ts` (multi-model probe) | `citation_tests`, `citation_results` | Multi-model path labels `cited` / `not_cited` / error per model. Legacy path wrote errors as `mentioned:false` (fixed: `measurement_status`) | PARTIAL → improved |
| URL verification | `citationVerifier.ts` L1 HEAD/GET existence, L2 embedding relevance, L3 LLM support judge, L4 LLM faithfulness | `citation_verification_results`; stamps `citation_results.verification_status` | Before fix: timeout, 403, 429, 5xx and "page exists but content unfetchable" all became `hallucinated`. No SSRF guard. Fixed: only 404/410 → `hallucinated`; others → `unreachable` / verdict `error`; every hop DNS-checked | FIXED (tests) |
| Entity attribution | `CitationAttribution` on results; whole-word brand match (PR #282); `canonical_entity_id`, `match_rule`, `match_evidence_ids` columns | `citation_results` | Columns existed only after patch-path fixes; patch rollback bug (PR-P0-01) means prod may lack some | PARTIAL, prod UNVERIFIED |
| Source authority | authority score is evidence-only since PR #282 | audit result JSON | Not independently verified; earlier live note: example.com scored authority 100 | UNVERIFIED |
| Provenance | `cite_ledger` / `citation_ledger` append-only (BEFORE UPDATE/DELETE triggers raise) | ledger tables | Triggers present in DDL; `citationLedgerDbTriggers.integration.test.ts` fails on fixture drift so not proven | PARTIAL |
| Historical tracking | `mention_trend_snapshots`, `score_trends`, `audit_score_snapshots` (with `score_version`) | yes | `methodology_version` back-filled to `'2026.1'` for every completed audit with NULL — fabricates provenance for old audits | PARTIAL |
| Citation revalidation | `startCitationRevalidationLoop` (automation role) | | Runs only where `automation` role runs; 3 automation replicas, duplicate-run safety not verified | UNVERIFIED |
| Conflict resolution | `graphResolutionService.runResolution`, `claim_clusters`, `resolutions` | yes | Was callable cross-tenant (fixed). Rewrites resolution rows; no audit event | PARTIAL |

## Required distinctions

| Distinction | Held? | Evidence |
|---|---|---|
| `not_checked` vs `absent` | Now yes in tester summary (`results_provider_error`, `mention_rate_status`) and verifier (`unreachable`). Multi-model path already did | tests in `productionAuditRemediation.test.ts` |
| `absent` vs `misattributed` | Verifier: `contradicts` → `misattributed`; tester: attribution outcome | code |
| `mentioned` vs `cited` | `CitationAttribution` separates mention from citation (Signal) | type + code |
| `cited` vs `authoritative` | No per-citation authority weight found | gap |
| `retrieved` vs `used` | Not modelled | gap |
| provider-reported vs independently verified URL | Verifier writes a separate result table; reports do not consistently show which | partial |
| search snippet vs fetched page | Verifier fetches the page; tester stores excerpts from model answers only | partial |

## Findings specific to this area

- **PR-P1-02 (fixed).** `calculateCitationSummary` divided mentions by *all* rows including
  `Error: ...` rows written on provider failure and suppressed queries. A provider outage lowered the
  mention rate. Now excluded from the denominator and counted separately; a run with no real observation is
  `mention_rate_status: 'not_measured'`. `mention_rate` stays a number for API compatibility; consumers should
  read the status (follow-up: make it `null` when not measured, with a client change).
- **PR-P1-03 (fixed).** Verifier existence check: see matrix. Also closed SSRF: cited URLs come from model
  output and could point at `169.254.169.254`, `*.railway.internal`, Redis, etc.; the verifier stored up to 500
  chars of fetched content and an LLM-extracted quote.
- **P2 (open).** When embeddings fall back to `local-hash-v1`, `relevance_score` is a hash cosine with no
  semantic meaning, yet `diagnoseProblemType` uses it to choose `out_of_context` vs `overgeneralized`. The
  method is recorded (`fallback_hash`), but the derived problem type should be `null` in that case.
  Earlier live notes record OpenAI embeddings returning 401 in prod, so this path is likely common.
- **P2 (open).** `persistResult` failures are swallowed, but the worker still stamps `citation_results` as
  verified, so the UI can show "verified" with no stored evidence row.
- **P2 (open).** L3 "verified" is a single LLM judge's opinion. It should be labelled "model-judged support",
  not "verified", or require a second judge.
- **Not verified:** whether providers actually return citations (no keys), Perplexity/Sonar URL metadata,
  Google AI search (no integration found that reaches Google's AI Overviews directly).

## Provider failure handling

| Failure | Legacy tester (before) | Legacy tester (after) | Multi-model probe |
|---|---|---|---|
| Auth / 401 / 403 | `mentioned:false`, counted | excluded, `provider_error` | status error, excluded |
| Rate limit / 429 | counted | excluded | excluded |
| Timeout | counted | excluded | excluded |
| Whole query failed | counted for every platform | excluded | n/a |
| Empty / malformed response | parsed as no mention (counted) | unchanged: **still counted** (open P2) | depends on parser |
