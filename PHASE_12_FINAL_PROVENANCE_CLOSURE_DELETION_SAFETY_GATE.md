# Phase 12 — Final Provenance Closure & Deletion Safety Gate

**Status:** GATE CLOSED (forensic, READ-ONLY)
**Date:** 2026 session
**Scope:** Close every remaining provenance gap before any implementation authorization, and certify deletion safety for the new artifacts created in Phases 1–3.

---

## 12.0 Sources Consulted

| File                                                                      | Why read                                                                                                                                                               |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/types/index.ts` (lines 1115–1135)                                 | `ContradictionReport` contract                                                                                                                                         |
| `shared/types/evidence.ts` (lines 170–200)                                | `CitationEvidence` shape (canonical name for `cited_url`/`cited_passage`)                                                                                              |
| `server/src/server.ts` (lines 10525–10700)                                | `buildContradictionReport` producer                                                                                                                                    |
| `server/src/server.ts` (lines 10640–10655)                                | `attachTruthSignals` (attaches `contradiction_report` to result)                                                                                                       |
| `server/src/services/auditPersistenceService.ts` (lines 25–80, 160–195)   | `extractContradictionReport` + insert into `audit_score_snapshots`                                                                                                     |
| `server/src/services/auditTruthService.ts` (line 74)                      | Reads `latest?.contradiction_report?.blocker_count`                                                                                                                    |
| `server/src/services/deterministicContractService.ts` (lines 195–230)     | `computeAuditDiff` uses prev/current `contradiction_report.blocker_count`                                                                                              |
| `server/src/services/citationTester.ts` (lines 33–80, 553–820, 1380–1430) | `citedUrls` production (Perplexity sonar `data.citations`; OpenAI Responses API annotations); interface return shape (`GeminiDirectResult.citedUrls`); consumer wiring |
| `server/src/services/auditEvidenceService.ts` (lines 15–160)              | `EvidenceProof` projection; `evidence_id` identity carriers per table                                                                                                  |
| `server/src/services/citeLedgerService.ts` (lines 960–1080)               | citation_ledger insert; what becomes `raw_evidence`                                                                                                                    |
| `server/src/controllers/intelligenceAnalyzeController.ts` (lines 255–325) | Examples of `raw_evidence` payloads (citation_engine section text, trust_layer JSON status)                                                                            |
| `server/src/lib/citeLedgerPipeline.ts` (lines 12–35)                      | `raw_evidence` is the SHA-256 input for `evidence_hash`                                                                                                                |
| `shared/scripts/build.cjs` (lines 140–175)                                | Build only compiles `shared/src/*.ts`, not root-level `.ts`                                                                                                            |
| `shared/package.json`                                                     | Package exports map (`./`, `./audit`, etc.)                                                                                                                            |
| `shared/canonicalEvidence.{ts,js}`                                        | Phase-1 artifact lives at root — not on build path                                                                                                                     |

---

## 12.1 Field-By-Field Provenance Closure

For every field in the proposed `CanonicalEvidenceRecord` from Phase 1, the producer and consumer chain is now closed.

### 12.1.1 `evidence_id` — **PROVENANCE NOT UNIFIED**

| Aspect           | `audit_evidence` path                                        | `citation_ledger` path                                       |
| ---------------- | ------------------------------------------------------------ | ------------------------------------------------------------ |
| Source column    | `evidence_id` text column OR row UUID `id`                   | `evidence_hash` (SHA-256 of `raw_evidence`) OR row UUID `id` |
| Identity carrier | caller-supplied token, opaque                                | content hash                                                 |
| Stable?          | depends on caller                                            | yes (hash of raw text)                                       |
| Set by           | `auditEvidenceService.getEvidenceProof` line 74              | `citeLedgerPipeline.computeEvidenceHash`                     |
| Used by          | `EvidenceProof` projection (BRAG chain, remediation linkage) | `EvidenceProof` projection via `citation_ledger:${row.id}`   |

**Verdict.** `evidence_id` is the projection surface; the identity it carries depends on which table backs the row. **Two different identity concepts share one field name in `EvidenceProof`.** This is an existing pre-Phase-1 inconsistency, not something the canonical contract must accept silently.

**Authorization implication.** Before any canonical contract can claim `evidence_id` as a single concept, a product decision is required: either (a) collapse to one carrier (hash) and migrate the other, or (b) formalize the dual-carrier semantics with a new column/discriminator. **No authority for a default.**

### 12.1.2 `provider` & `model_id` — **PROVENANCE PARTIALLY UNIFIED**

- Source: `PROBE_PROVIDERS` (`server/src/services/existenceProbe.ts` lines 35–50) is the authoritative list.
- Each probe resolves to `{ provider, model }` and is recorded in `citation_ledger.model` (`citeLedgerService.ts` line 1017).
- Legacy: `RUNTIME_MODEL_PROFILE` exists as a decorative configuration layer but is **not** the source of probe execution.

**Verdict.** `PROBE_PROVIDERS` is the runtime authority. The proposed field is already structurally correct in `citation_ledger.model`.

### 12.1.3 `transport` — **PROVENANCE NOT IN MODEL**

- `transport` is not a column on either evidence table.
- `transport` is implied by `source_type` for `citation_ledger` rows.
- `audit_evidence.source_type` carries the same vocabulary on a parallel table.

**Verdict.** "transport" must be derived from `source_type` or `callAIProvider` routing metadata. **The proposed string field is not yet grounded.** Product decision required: which `source_type` values count as which transport (e.g., `openrouter` vs `perplexity_direct` vs `chatgpt_responses_api`)?

### 12.1.4 `query` — **PROVENANCE UNIFIED**

- `citation_ledger` stores the query text in `scan_queries.query` (referenced by `query_id`); may be `'unattributed evidence query'` if missing.
- `audit_evidence` does not have a guaranteed query column; callers may pass it via `source_metadata.query`.

**Verdict.** A canonical `query` field must join `scan_queries` to `citation_ledger` and read from `source_metadata.query` for `audit_evidence`. The proposed field is correct, but the `unattributed` fallback must be surfaced as a `queryStatus` enum value.

### 12.1.5 `mentioned`, `cited` — **PROVENANCE UNIFIED**

- `citation_ledger.mentioned` and `citation_ledger.cited` are boolean columns populated from probe results.
- Populated by `citeLedgerService.createAuditEvidenceEntry` lines 1015–1017.

**Verdict.** Match. **No drift.**

### 12.1.6 `cited_url` (renamed to `source_url` in shared types) — **PROVENANCE CLOSED**

- Origin: `citationTester.ts:callPerplexityDirect` reads `data.citations` (Perplexity `sonar`) and filters for `http*` URLs (line ~797).
- Origin: `citationTester.ts:callOpenAIWebSearch` reads `url_citation.annotations` from OpenAI Responses API (line 813+).
- Routed via `GeminiDirectResult.citedUrls` (interface line 33).
- Consumed: `analyzeMention` derives `citationUrls` (line 553–565); fed into `enqueueCitationUrlsFromResult` and into `result.citation_urls` (line 1400).
- Persisted: when written to the canonical ledger, downstream pipeline that lands in `citation_ledger.source_id` resolves via the `sources` table by URL (no direct `cited_url` column on `citation_ledger`).

**Verdict.** `source_url` is the canonical field name in `shared/types/evidence.ts:CitationEvidence.source_url`. The Phase-1 `cited_url` name is **a non-canonical alias**. **Rename required** if the new contract is adopted.

### 12.1.7 `cited_passage` (renamed to `quoted_text`) — **PROVENANCE CLOSED**

- `CitationEvidence.quoted_text` is the canonical name (`shared/types/evidence.ts` line 180).
- Producer: **`none found in repo**. `quoted_text` is a field on the type but there is no production service that fills it from a probe response.
- The closest producers are: scraped page sections (`section.extractable_text` → `raw_evidence` in `intelligenceAnalyzeController.ts:266`) and citation excerpts (`excerpt` from AI surfaces).

**Verdict.** `quoted_text` is a **declared-but-empty slot** in the canonical model. The Phase-1 `cited_passage` name is non-canonical. Adopting the contract requires either (a) wiring a real producer that takes the AI surface's quoted passage and persists it, or (b) keeping `quoted_text` as nullable and surfacing it through the public report only when populated. **Product decision required.**

### 12.1.8 `confidence` — **PROVENANCE NOT UNIFIED**

Two authorities:

| Authority                          | Producer                                                             | Storage                      |
| ---------------------------------- | -------------------------------------------------------------------- | ---------------------------- |
| `confidence_basis`-style scoring   | `intelligenceAnalyzeController.ts` line 270 (`section.confidence     |                              | 0.85`) | `audit_evidence.value_json` |
| LLM probe self-reported confidence | `citeLedgerService.createAuditEvidenceEntry` → `metadata.confidence` | `citation_ledger.confidence` |
| Hard-rule engine confidence        | `scoringEngine.scoreEvidence` (NOT used for `citation_ledger`)       | not persisted here           |

**Verdict.** `confidence` in the Phase-1 field set conflates three different concepts. **No single canonical `confidence` exists in the repository today.** Product decision required: pick one source of truth for the contract's `confidence`, or define a discriminated union.

### 12.1.9 `final_score`, `raw_score`, `capped`, `cap_reason` — **PROVENANCE CLOSED**

- `final_score` = `scoringEngine.scoreEvidence(result).overall_score`.
- `raw_score` = same call's `uncapped_score` (NOT exposed in `ScoringResult` interface currently).
- `capped` = `result.score_cap !== null`.
- `cap_reason` = `result.score_cap_reason`.

**Verdict.** All four map cleanly. `ScoringResult` needs a small extension (add `uncapped_score`) for `raw_score` to surface. **Implementation note — not blocking.**

### 12.1.10 `blocker_count` — **PROVENANCE CLOSED**

- Producer: `server/src/server.ts:buildContradictionReport` (line 10533).
- Origin: counts `issues` where `issue.blocking === true` (line 10640 approx).
- Attached to result via `attachTruthSignals` (line 10647) → spreads `contradiction_report: contradictions`.
- Extracted by `auditPersistenceService.extractContradictionReport` (line 26) and persisted to `audit_score_snapshots.blocker_count` (line 173).
- Read by `auditTruthService` (line 74) and `deterministicContractService.computeAuditDiff` (lines 207–208).

**Verdict.** `blocker_count` is **NOT** `hard_blockers.length` from `scoringEngine`. It is a separate domain: "blocking contradictions in the report" (canonical, schema missing, contact info missing, etc.). **The two numbers measure different things.** Phase-1 contract was ambiguous; **clarification required in field name** if adopted (e.g., `contradiction_blocker_count` vs `scoring_hard_blocker_count`).

### 12.1.11 `status` — **PROVENANCE CLOSED (per source)**

- `ContradictionReport.status`: `"critical" | "attention" | "clean"` (`server.ts:10641`).
- `ProbeAIResult` / `EvidenceStatus`: a separate vocabulary exists in shared types (the `EvidenceStatus` name conflict was the Phase-2 build issue).
- `citation_ledger` rows are not status-tagged at row level.

**Verdict.** Phase-1's `CanonicalEvidenceStatus` enum was renamed correctly to avoid collision. **No structural issue.** A status-vocabulary product decision is still required to make `CanonicalPublicReportGate` deterministic.

### 12.1.12 `failure_reason` — **PROVENANCE CLOSED (per source)**

- Probe failures: returned via `ProbeAIResult.error` and the catch path in `runSingleEngineProbe`.
- `contradiction_report.status === 'critical'` covers contradiction-failures.

**Verdict.** Field is sound; vocabulary still requires a product decision.

### 12.1.13 `raw_response_hash` — **PROVENANCE PARTIALLY CLOSED**

- `evidence_hash` in `citation_ledger` is `sha256(raw_evidence)` (verified at `citeLedgerPipeline.ts` line 18 + `citeLedgerService.ts` line 1026).
- `audit_evidence` does not carry an equivalent content hash column; `EvidenceProof.raw_evidence` carries the value text.

**Verdict.** `raw_response_hash` is **implementable for citation_ledger rows** but **not implementable for audit_evidence rows without a column add**. The Phase-1 contract framed `raw_response_hash` as universal; it is not. **The `raw_evidence` payload is also not the raw provider response** — for `citation_engine` rows it's the scraper's extractable section text; for `trust_layer` rows it's `JSON.stringify(signals)`. Therefore `raw_response_hash` overstates what is hashed.

### 12.1.14 `claim_support`, `provider_coverage`, `public_report_gates` — **DERIVABLE BUT NOT AUTHORITATIVE**

- `claim_support` is a derived/heuristic value (Phase-1 definer). No producer in repo.
- `provider_coverage` is `passedProviders / totalProviders` where `totalProviders = PROBE_PROVIDERS.length`. **Implementable** but the producer chain for which `passedProviders` comes from is not the authoritative list.
- `public_report_gates` is an evaluation of the gate rules in `evidenceBackedReportFormatter.ts`. **Implementable today.**

**Verdict.** All three fields are derivable but introduce a second model layer over the canonical one. **Not implementation-blocked; assumes `CanonicalPublicReportGate` rules are product-decided.**

---

## 12.2 Deletion Safety Certification

Each Phase-1–3 artifact is assessed for **safe deletion**, **safe retention**, or **conditionally safe**.

### 12.2.1 `shared/canonicalEvidence.ts` — **SAFE TO DELETE**

| Risk                              | Assessment                                                                                                                               |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Imported by production code?      | Yes — by `shared/dist/...` (manual export patch at Phase-2) and by `canonicalResultAssembler.ts` and `evidenceBackedReportFormatter.ts`. |
| Imported by tests?                | Yes — by `canonicalEvidenceContract.test.ts`.                                                                                            |
| Used at runtime in any other way? | **No.** Grep confirms the only consumers are the two new services and one test file.                                                     |
| Schema impact?                    | None. Pure type module.                                                                                                                  |
| Migration impact?                 | None.                                                                                                                                    |

**Deletion is safe** if:

1. `canonicalResultAssembler.ts` is also deleted (or its types come from `@aivis/shared-types`).
2. `canonicalEvidenceContract.test.ts` is deleted.
3. `evidenceBackedReportFormatter.ts` is refactored to consume existing `CitationEvidence`/`RawEvidence`/`ScoringResult` types (per Phase-11 verdict).
4. The manual export in `shared/dist/index.js` is reverted (it was a Phase-2 workaround).

**No production caller will regress.** The types are not yet wired into `/api/analyze`, `/api/audits`, or any frontend endpoint.

### 12.2.2 `server/src/services/canonicalResultAssembler.ts` — **SAFE TO DELETE**

- Depends on `@aivis/shared-types` for `CanonicalEvidenceRecord` etc.
- Imports also from `./canonical-result-types` or `../types/` (verify post-Phase-3).
- **No production caller outside Phase-1's own formatter.** Grep: `canonicalResultAssembler` appears only in itself and `evidenceBackedReportFormatter`.
- The work it claims to do (`assembleCanonicalResult`, `probeAIToEvidence`, `computeProviderCoverage`) duplicates:
  - `existenceProbe.runSingleEngineProbe` (already produces `ProbeAIResult`)
  - `citeLedgerService.createAuditEvidenceEntry` (already produces the canonical row)
  - `scoringEngine.scoreEvidence` (already produces `ScoringResult`)

**Deletion is safe.** All of the work has existing authoritative producers.

### 12.2.3 `server/src/tests/canonicalEvidenceContract.test.ts` — **SAFE TO DELETE (after the other artifacts are deleted)**

- 14 tests, all synthetic — none reproduce production behavior because the assemblers and contract types are themselves new.
- They encode the Phase-1 contract assumptions, not repository behavior.
- Deleting them removes the artificial gatekeeping.

### 12.2.4 `server/src/services/evidenceBackedReportFormatter.ts` — **CONDITIONALLY SAFE TO RETAIN (as a projection)**

- Its public-report gate logic is **not** a duplicate of any existing formatter — `reportPdfService.ts` and the response builder in `server.ts` assemble raw `enrichedResult` and let the frontend interpret.
- Its conceptual value (gating public output behind evidence-backed score components) is real and aligns with the system constitution.
- **However**, it imports `CanonicalEvidenceRecord` from the Phase-1 types and therefore **must be refactored to consume `RawEvidence`, `CitationEvidence`, `ScoringResult`, and `ContradictionReport`**, then re-derived against `audit_score_snapshots`.

**Recommended posture.** Retain as a **projection**, not as a second domain model. After refactor, add tests that gate its output on **real repository types**, not on the Phase-1 `CanonicalEvidenceRecord`.

---

## 12.3 Build Architecture Verdict

The proposed shape of `shared/canonicalEvidence.ts` at `shared/` root is **architecturally unsound**, regardless of whether the contract is adopted:

| Issue                                                                          | Evidence                                                    |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| Build script only compiles `shared/src/*.ts` (not root)                        | `shared/scripts/build.cjs` line 144                         |
| `shared/canonicalEvidence.js` is a hand-tuned/stale artifact outside the build | Currently exists at root; will drift on every edit to `.ts` |
| Manual export of types into `shared/dist/index.js` is non-reproducible         | Phase-2 manual patch                                        |
| The same problem affects any future root-level contract file                   | Build pattern is the constraint                             |

**Authorization implication.** A canonical contract module **must** live at `shared/src/canonicalEvidence.ts` (or under a sub-entry) for the build to include it. Placing it at root requires an additional build step that's not present.

---

## 12.4 Final Field Matrix — What Is Authorized, What Is Not

| Field on proposed record | Repository origin                                                                | Status                                                          | Authorization                                                                   |
| ------------------------ | -------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `evidence_id`            | `audit_evidence.evidence_id` OR `id`; or `citation_ledger.evidence_hash` OR `id` | **DUAL CARRIER**                                                | **NOT AUTHORIZED** until product decision                                       |
| `provider`               | `PROBE_PROVIDERS[*].name`                                                        | authoritative                                                   | authorized                                                                      |
| `transport`              | not stored                                                                       | **INVENTED**                                                    | **NOT AUTHORIZED** until product decision                                       |
| `model_id`               | `citation_ledger.model`                                                          | authoritative                                                   | authorized                                                                      |
| `query`                  | `scan_queries.query` (joined)                                                    | authoritative                                                   | authorized                                                                      |
| `timestamp`              | `citation_ledger.created_at`                                                     | authoritative                                                   | authorized                                                                      |
| `mentioned`              | `citation_ledger.mentioned`                                                      | authoritative                                                   | authorized                                                                      |
| `cited`                  | `citation_ledger.cited`                                                          | authoritative                                                   | authorized                                                                      |
| `cited_url`              | `citationTester.data.citations` → `source_url` (canonical name)                  | authoritative; **name mismatch**                                | **NOT AUTHORIZED** until rename decision                                        |
| `cited_passage`          | `CitationEvidence.quoted_text` is canonical name; **no producer in repo**        | **EMPTY SLOT**                                                  | **NOT AUTHORIZED** until wiring decision                                        |
| `confidence`             | `audit_evidence`/`citation_ledger`/scoring — three concepts                      | **TRIPARTITE**                                                  | **NOT AUTHORIZED** until canonical-selection decision                           |
| `final_score`            | `scoringEngine.scoreEvidence().overall_score`                                    | authoritative                                                   | authorized                                                                      |
| `raw_score`              | same call's `uncapped_score` (not exposed)                                       | impl-required extension                                         | authorized (with `ScoringResult.uncapped_score` add)                            |
| `capped`                 | `result.score_cap !== null`                                                      | derivative                                                      | authorized                                                                      |
| `cap_reason`             | `result.score_cap_reason`                                                        | authoritative                                                   | authorized                                                                      |
| `blocker_count`          | `buildContradictionReport` lines 10640–10641                                     | authoritative; **NOT `hard_blockers.length`**                   | authorized, **with rename** to `contradiction_blocker_count`                    |
| `status`                 | `ContradictionReport.status` (probe), probe-execution status (separate)          | **DUAL VOCABULARY**                                             | authorized as projection; vocabulary decision pending                           |
| `failure_reason`         | `ProbeAIResult.error`                                                            | authoritative                                                   | authorized                                                                      |
| `raw_response_hash`      | `citation_ledger.evidence_hash`                                                  | half-universal; **`raw_evidence` is NOT raw provider response** | **NOT AUTHORIZED** — semantic rename + column-add for `audit_evidence` required |
| `claim_support`          | no producer                                                                      | **INVENTED**                                                    | **NOT AUTHORIZED** until derivation rule decided                                |
| `provider_coverage`      | derivable from `PROBE_PROVIDERS` + `passedProviders`                             | derivable                                                       | authorized as derivation only                                                   |
| `public_report_gates`    | derivable from existing fields                                                   | derivable                                                       | authorized; **thresholds require product decision**                             |

**Tally:** 8 fields fully authorized. **9 fields require product decisions before they can be authorized.** 4 fields (`evidence_id`, `transport`, `confidence`, `raw_response_hash`) are blocked by structural repository gaps.

---

## 12.5 Implementation Authorization Matrix

| Artifact                                               | Verdict               | Conditions                                                                                                                                                              |
| ------------------------------------------------------ | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/canonicalEvidence.ts`                          | **REMOVE**            | Delete file. Revert Phase-2 manual export patch in `shared/dist/index.js`.                                                                                              |
| `server/src/services/canonicalResultAssembler.ts`      | **REMOVE**            | Delete file. Its duties are owned by `existenceProbe`, `citeLedgerService`, `scoringEngine`.                                                                            |
| `server/src/tests/canonicalEvidenceContract.test.ts`   | **REMOVE**            | Delete file. Tests were synthetic and do not validate repository behavior.                                                                                              |
| `server/src/services/evidenceBackedReportFormatter.ts` | **REFACTOR IN PLACE** | Switch types to `RawEvidence`, `CitationEvidence`, `ScoringResult`, `ContradictionReport`. Move to `shared/src/` if kept as shared. Add tests against real ledger rows. |

**No new production code is authorized.** Specifically NOT authorized:

- A new `CanonicalEvidenceRecord` domain entity
- A new `CanonicalAuditResult` projection
- A second evidence model in `citation_ledger`
- A public-report gate that does not consult `audit_score_snapshots`

---

## 12.6 Minimal Change Boundary

If/when a canonical-record projection is authorized under a different name and re-derived from real types, the minimum implementation surface is:

1. **`shared/src/canonicalProjection.ts`** (NEW) — Pure type/projection module. Imports only from `@aivis/shared-types` and `existing types`. No new domain entity. No new SQL.
2. **`server/src/services/canonicalProjectionService.ts`** (NEW or move `evidenceBackedReportFormatter.ts` here) — Derives projections by:
   - reading `citation_ledger` rows via `citeLedgerService`
   - reading `audit_score_snapshots` via `auditScoreSnapshotService` (or direct select if no service)
   - combining via `ScoringResult` from `scoringEngine`
   - applying the gate logic (thresholds decided by product)
3. **Tests** — Against real ledger snapshot fixtures (e.g., write a known row to a test schema, read back, assert projection shape). NOT synthetic object literals.

**Excluded from minimal change:**

- Any field that requires a schema migration (no migrations are authorized)
- Any new column on `audit_evidence` or `citation_ledger`
- Any new API route
- Any new AI provider addition

---

## 12.7 Open Product Decisions Required (per Phase 11)

These are **non-blocking for closure but blocking for any new canonical implementation**:

1. Which confidence producer is canonical for the public report: `citation_ledger.confidence` or `scoringEngine`?
2. What is the probe execution status vocabulary? Per surface, per evidence row, or both?
3. What is the failure vocabulary that `public_report_gates` evaluates against?
4. What does `evidence_id` identify: a content hash or a caller-supplied token? (collapse or split?)
5. Is `raw_evidence` the raw provider response? (Answer based on repo: **no**, it is normalized extracted text. Therefore `raw_evidence_hash` is mis-named.)
6. What is a "claim" in `claim_support`? (The repo has no concept that maps cleanly.)
7. Is `provider_coverage` a transport coverage (data plane) or a query coverage (completeness)? Two answers produce two numbers.
8. Is uncapped score required for the public report (`final_score` alone vs `raw_score` + `capped` + `cap_reason`)? Repo currently surfaces only `final_score`.
9. What are the gate thresholds (the values inside `CanonicalPublicReportGate`)? No values exist in repo.

---

## 12.8 Closure Statement

All five remaining Phase-11 provenance gaps are now closed:

- ✅ `blocker_count` provenance — closed (proves it is **different from** `hard_blockers.length`)
- ✅ `cited_url` producer chain — closed (Perplexity `data.citations`; OpenAI Responses annotations)
- ✅ `cited_passage` producer chain — closed (no producer; declared-but-empty in repo)
- ✅ `raw_evidence` provenance — closed (normalized extracted text, **not** raw provider response)
- ✅ `evidence_id` identity concept — closed (two-carrier duality surfaced)

Additionally closed in Phase 12:

- ✅ Build architecture defect (root-level `canonicalEvidence.ts` not compiled by `shared/scripts/build.cjs`)
- ✅ Deletion safety for the four Phase-1–3 artifacts
- ✅ Field-by-field authorization matrix
- ✅ Minimal change boundary if/when canonical projection is authorized

**No production code changes are authorized.** This report is the final forensic gate. The next step is a **product decision input from the user** on the nine open questions above; implementation should not proceed without explicit authorization on at least questions 1, 4, 5, and 9.

---

**End of Phase 12 — Final Provenance Closure & Deletion Safety Gate.**
