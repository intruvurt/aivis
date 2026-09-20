# Phase 11 — Implementation Authorization & Minimal Change Boundary Gate

## Executive Finding

The repository's production architecture is **already canonical** with `citation_ledger` as the explicit immutable evidence authority. The proposed `CanonicalEvidenceRecord` is **not justified** as a new domain entity. A read-model projection may be justified, but it must consume existing types rather than create a second authority.

**No implementation is authorized at this time.** The remaining provenance gaps must be closed before any change boundary can be established.

---

## 1. Reconciliation of All Previous Findings

| Finding                                                                          | First Discovered | Later Evidence                                    | Final State                |
| -------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------- | -------------------------- |
| `citation_ledger` is the immutable evidence authority                            | Phase 8          | Migration 026 comment                             | **ESTABLISHED**            |
| `RawEvidence` / `CitationEvidence` / `EntityEvidence` are domain representations | Phase 8          | `shared/types/evidence.ts`                        | **ESTABLISHED**            |
| `ScoringResult` and `audit_score_snapshots` are score authorities                | Phase 8          | `scoringEngine.ts`, migration 030                 | **ESTABLISHED**            |
| `CanonicalEvidenceRecord` is not needed as a new domain entity                   | Phase 9          | Existing types cover all concepts                 | **ESTABLISHED**            |
| `raw_evidence` provenance is not proven                                          | Phase 9          | `citeLedgerService.ts:971`                        | **INSUFFICIENT EVIDENCE**  |
| `evidence_hash` is SHA-256 of `raw_evidence`                                     | Phase 9          | `citeLedgerPipeline.ts`                           | **ESTABLISHED**            |
| `blocker_count` provenance is not closed                                         | Phase 10         | `auditPersistenceService.ts:155`                  | **INSUFFICIENT EVIDENCE**  |
| `cited_url` / `cited_passage` producer provenance is not closed                  | Phase 10         | `CitationEvidence` exists but producer not traced | **INSUFFICIENT EVIDENCE**  |
| `raw_score` is not persisted/exposed                                             | Phase 10         | `uncappedScore` is local variable                 | **ESTABLISHED**            |
| `status` is not established                                                      | Phase 7A         | No probe execution status model                   | **MISSING DOMAIN CONCEPT** |
| `failure_reason` is not established                                              | Phase 7A         | `absenceReason` describes absence, not failure    | **MISSING DOMAIN CONCEPT** |
| `confidence` has six different producers                                         | Phase 7A         | Six different confidence fields                   | **INSUFFICIENT EVIDENCE**  |
| `evidence_id` has three possible identity concepts                               | Phase 9          | `id`, `evidence_hash`, `ledger_hash`              | **INSUFFICIENT EVIDENCE**  |
| `raw_response_hash` is not proven equivalent to `evidence_hash`                  | Phase 9          | `raw_evidence` provenance unknown                 | **INSUFFICIENT EVIDENCE**  |
| `claim_support` is not defined                                                   | Phase 7A         | No claim concept in repository                    | **MISSING DOMAIN CONCEPT** |
| `provider_coverage` is not defined                                               | Phase 7A         | No coverage concept in repository                 | **MISSING DOMAIN CONCEPT** |
| `public_report_gates` is presentation policy                                     | Phase 7          | Separate from evidence                            | **ESTABLISHED**            |
| Build architecture has source/dist fragility                                     | Phase 3.5        | `canonicalEvidence.ts` at root level              | **ESTABLISHED**            |
| `PROBE_PROVIDERS` is authoritative for probe execution                           | Phase 6          | `existenceProbe.ts:35-50`                         | **ESTABLISHED**            |
| `RUNTIME_MODEL_PROFILE` is legacy/decorative                                     | Phase 6          | Not consumed by probes                            | **ESTABLISHED**            |
| `provider_name` and `provider` are duplicates                                    | Phase 7          | Both map to `ProbeAIResult.engine`                | **DUPLICATE**              |
| `transport` maps to `ProbeAIResult.via`                                          | Phase 7          | `existenceProbe.ts:35-50`                         | **ESTABLISHED**            |
| `model_id` maps to `ProbeAIResult.model`                                         | Phase 7          | `existenceProbe.ts:35-50`                         | **ESTABLISHED**            |
| `final_score` maps to `ScoringResult.overall_score`                              | Phase 7          | `scoringEngine.ts:382`                            | **ESTABLISHED**            |
| `cap_reason` maps to `ScoringResult.score_cap_reason`                            | Phase 7          | `scoringEngine.ts:384`                            | **ESTABLISHED**            |
| `capped` is derivable from `score_cap !== null`                                  | Phase 7          | DERIVABLE                                         | **ESTABLISHED**            |
| `mentioned` and `cited` are observed values                                      | Phase 7          | `ProbeAIResult`                                   | **ESTABLISHED**            |
| `query` maps to `ProbeResult.query`                                              | Phase 7          | `existenceProbe.ts`                               | **ESTABLISHED**            |
| `timestamp` maps to `ProbeResult.probed_at`                                      | Phase 7          | `existenceProbe.ts`                               | **ESTABLISHED**            |

---

## 2. Remaining Provenance Gaps

### 2.1 `blocker_count` Provenance

**File:** `server/src/services/auditPersistenceService.ts:155`

```typescript
Number(contradictionReport?.blocker_count || 0),
```

**Finding:** `audit_score_snapshots.blocker_count` is populated from `contradictionReport?.blocker_count`, NOT from `hard_blockers.length`.

**Producers:**

- `hard_blockers` — created in `scoringEngine.ts:367-380` (array of blocker descriptions)
- `contradictionReport.blocker_count` — created elsewhere (not traced in this phase)

**Verdict:** **INSUFFICIENT EVIDENCE.** The relationship between `hard_blockers.length` and `contradictionReport.blocker_count` is not proven. They may be:

1. Exactly equal (`hard_blockers.length === contradictionReport.blocker_count`)
2. Independently calculated
3. Different blocker concepts

**Until this is traced, `blocker_count` should NOT be treated as ready for canonical projection.**

### 2.2 `cited_url` Provenance

**Producers:**

- `ProbeWebResult.url` — web search result URL
- `CitationEvidence.source_url` — citation source URL
- `citation_ledger.source_id` → `sources.url` — persisted source URL

**Verdict:** **INSUFFICIENT EVIDENCE.** The exact source of the URL that represents an AI citation is not traced. `ProbeWebResult.url` is a web search result URL, not necessarily a citation source URL.

### 2.3 `cited_passage` Provenance

**Producers:**

- `ProbeAIResult.excerpt` — extraction window
- `CitationEvidence.quoted_text` — cited passage
- `citation_ledger.raw_evidence` — persisted raw evidence

**Verdict:** **INSUFFICIENT EVIDENCE.** The exact path to `CitationEvidence.quoted_text` is not traced. It may be:

- Actual model-provided cited text
- Extracted surrounding text
- A web-page excerpt
- An extraction window
- Normalized content

---

## 3. Score Authority Closure

### 3.1 Score Chain

```
SSFREvidenceItem[]
    ↓
scoringEngine.ts → ScoringResult
    ↓
auditPersistenceService.ts → audits.result (JSONB)
    ↓
audit_score_snapshots table (migration 030)
    ↓
API
    ↓
Frontend
```

### 3.2 `raw_score` Status

**Finding:** `uncappedScore` is a local variable in `scoringEngine.ts:319`. It does NOT cross the function boundary. The scoring engine returns `overall_score`, `score_cap`, `score_cap_reason`, and `hard_blockers` — but NOT `uncapped_score`.

**Verdict:** `raw_score` requires an **IMPLEMENTATION CHANGE** to `scoringEngine.ts` to expose `uncapped_score` in the return value. This is not an already-established canonical field.

### 3.3 Is `raw_score` Actually Required?

**Finding:** No existing product behavior requires `raw_score`. The public report shows the final score. The frontend displays the final score. The API returns the final score.

**Verdict:** **INSUFFICIENT EVIDENCE** that `raw_score` is required by any existing product behavior. Do not assume that because the proposed contract contains `raw_score`, the product needs it.

---

## 4. Minimum Valid Projection

### 4.1 Projection from Already-Authoritative Fields

A legitimate projection can be constructed from already-authoritative fields:

```
provider        ← ProbeAIResult.engine
transport      ← ProbeAIResult.via
model          ← ProbeAIResult.model
query          ← ProbeResult.query
observed_at    ← ProbeResult.probed_at
mentioned      ← ProbeAIResult.mentioned
cited          ← ProbeAIResult.cited
final_score    ← ScoringResult.overall_score
score_cap      ← ScoringResult.score_cap
score_cap_reason ← ScoringResult.score_cap_reason
```

### 4.2 Projection Assessment

| Criterion                             | Assessment                                          |
| ------------------------------------- | --------------------------------------------------- |
| Duplicates persistence?               | ❌ No — projection is derived from in-memory values |
| Preserves provenance?                 | ✅ Yes — each field maps to a known source          |
| Loses evidence identity?              | ⚠️ Yes — no evidence_id in this projection          |
| Loses citation detail?                | ⚠️ Yes — no cited_url or cited_passage              |
| Loses provider failure information?   | ⚠️ Yes — no status or failure_reason                |
| Combines unrelated semantic concepts? | ❌ No — all fields are from the same probe          |

### 4.3 Verdict

A minimal projection is **justified** but **incomplete**. It covers the GREEN fields but loses evidence identity, citation detail, and provider failure information.

---

## 5. Proposed Canonical Artifacts Reassessment

### 5.1 `canonicalEvidence.ts`

| Question                                                                      | Answer                                                                  |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| A. Is it currently used?                                                      | ❌ No — 0 production imports                                            |
| B. If unused, does it represent a valid future projection boundary?           | ❌ No — duplicates existing types                                       |
| C. Does it introduce duplicate authority?                                     | ✅ Yes — duplicates `RawEvidence`, `CitationEvidence`, `EvidenceProof`  |
| D. Can its responsibility be expressed through an existing type/module?       | ✅ Yes — `RawEvidence` + `CitationEvidence` + `EvidenceProof`           |
| E. Would deleting it reduce architectural duplication?                        | ✅ Yes                                                                  |
| F. Would deleting it remove a potentially useful adapter/projection boundary? | ❌ No — the projection boundary can be expressed through existing types |

**Disposition:** **REMOVE**

### 5.2 `canonicalResultAssembler.ts`

| Question                                                                      | Answer                                    |
| ----------------------------------------------------------------------------- | ----------------------------------------- |
| A. Is it currently used?                                                      | ❌ No — 0 production imports              |
| B. If unused, does it represent a valid future projection boundary?           | ❌ No — existing types cover all concepts |
| C. Does it introduce duplicate authority?                                     | ✅ Yes — creates a second evidence model  |
| D. Can its responsibility be expressed through an existing type/module?       | ✅ Yes — `EvidenceProof`                  |
| E. Would deleting it reduce architectural duplication?                        | ✅ Yes                                    |
| F. Would deleting it remove a potentially useful adapter/projection boundary? | ❌ No                                     |

**Disposition:** **REMOVE**

### 5.3 `evidenceBackedReportFormatter.ts`

| Question                                                                      | Answer                                                                |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| A. Is it currently used?                                                      | ❌ No — 0 production imports                                          |
| B. If unused, does it represent a valid future projection boundary?           | ✅ Yes — presentation/read-model layer                                |
| C. Does it introduce duplicate authority?                                     | ❌ No — it's a presentation layer                                     |
| D. Can its responsibility be expressed through an existing type/module?       | ⚠️ Partially — `publicReportLinks.ts` exists but uses score-band copy |
| E. Would deleting it reduce architectural duplication?                        | ❌ No                                                                 |
| F. Would deleting it remove a potentially useful adapter/projection boundary? | ✅ Yes                                                                |

**Disposition:** **KEEP AS PROJECTION** — but must be refactored to consume existing types

### 5.4 `canonicalEvidenceContract.test.ts`

| Question                                                                      | Answer                                       |
| ----------------------------------------------------------------------------- | -------------------------------------------- |
| A. Is it currently used?                                                      | ✅ Yes — 14 tests pass                       |
| B. If unused, does it represent a valid future projection boundary?           | ❌ No — tests a duplicate model              |
| C. Does it introduce duplicate authority?                                     | ✅ Yes — tests a model that should not exist |
| D. Can its responsibility be expressed through an existing type/module?       | ✅ Yes — tests for existing types            |
| E. Would deleting it reduce architectural duplication?                        | ✅ Yes                                       |
| F. Would deleting it remove a potentially useful adapter/projection boundary? | ❌ No                                        |

**Disposition:** **REMOVE**

---

## 6. Build Architecture Decision

### 6.1 Current State

```
shared/
├── package.json
├── scripts/build.cjs
├── tsconfig.types.json
├── src/                    # Compiled by build script
│   ├── canonicalEntity.ts
│   ├── canonicalIntent.ts
│   └── ...
├── types/                  # Copied to dist/types/
│   ├── evidence.ts
│   ├── audit.ts
│   └── ...
├── *.ts (root level)       # NOT compiled by build script
│   ├── auditDegradation.ts
│   ├── canonicalEvidence.ts  ← NEW, manually compiled
│   └── ...
└── dist/                   # Generated by build
    ├── *.js
    ├── *.d.ts
    └── types/
```

### 6.2 Build Script Behavior

The `shared/scripts/build.cjs` script:

1. Compiles `.ts` files in `shared/src/` to `.js`
2. Copies root-level `.js` files to `dist/`
3. Does NOT compile root-level `.ts` files

### 6.3 Issue Classification

| Issue                                | Classification          |
| ------------------------------------ | ----------------------- |
| `canonicalEvidence.ts` at root level | **SOURCE PLACEMENT**    |
| Manual `tsc` compilation             | **BUILD INCLUSION**     |
| Manual `dist/index.js` patch         | **BUILD SCRIPT DEFECT** |

### 6.4 Intended Architecture

**Finding:** The intended architecture is:

- Root-level `.ts` files are **hand-maintained** with corresponding `.js` files
- `src/` files are **compiled** by the build script
- `types/` files are **copied** to `dist/types/`

**The build script does NOT compile root-level `.ts` files.** This is by design — root-level files have hand-maintained `.js` counterparts.

### 6.5 Why `canonicalEvidence.ts` Exposed the Problem

`canonicalEvidence.ts` was added at root level without a hand-maintained `.js` counterpart. The build script does not compile root-level `.ts` files, so the `.js` file had to be manually created.

### 6.6 Verdict

The build issue is a **real engineering defect** caused by adding a `.ts` file at root level without a hand-maintained `.js` counterpart. The fix is to either:

1. Move `canonicalEvidence.ts` to `shared/src/` (so the build script compiles it)
2. Create a hand-maintained `canonicalEvidence.js` (following the existing pattern)
3. Remove `canonicalEvidence.ts` entirely (recommended — see Section 5)

---

## 7. Product Decision Separation

| Field                 | Technical Source Exists? | Semantics Established? | Product Decision Required?                    |
| --------------------- | ------------------------ | ---------------------- | --------------------------------------------- |
| `confidence`          | ✅ Yes (six producers)   | ❌ No                  | **YES** — which producer's confidence?        |
| `status`              | ❌ No                    | ❌ No                  | **YES** — define probe execution states       |
| `failure_reason`      | ❌ No                    | ❌ No                  | **YES** — define failure vocabulary           |
| `evidence_id`         | ✅ Yes (three concepts)  | ❌ No                  | **YES** — which identity concept?             |
| `raw_response_hash`   | ⚠️ Partial               | ❌ No                  | **YES** — is `raw_evidence` the raw response? |
| `claim_support`       | ❌ No                    | ❌ No                  | **YES** — define claim concept                |
| `provider_coverage`   | ❌ No                    | ❌ No                  | **YES** — define coverage meaning             |
| `raw_score`           | ⚠️ Partial (local var)   | ❌ No                  | **YES** — is uncapped score required?         |
| `public_report_gates` | ❌ No                    | ❌ No                  | **YES** — define gate policy                  |

---

## 8. Final Implementation Authorization Matrix

### AUTHORIZED FOR IMPLEMENTATION

Only changes for which the repository provides complete evidence:

| Change                                          | Evidence                                                                       |
| ----------------------------------------------- | ------------------------------------------------------------------------------ |
| **Remove `canonicalEvidence.ts`**               | Duplicates existing types (`RawEvidence`, `CitationEvidence`, `EvidenceProof`) |
| **Remove `canonicalResultAssembler.ts`**        | Not needed — existing types cover all concepts                                 |
| **Remove `canonicalEvidenceContract.test.ts`**  | Tests a duplicate model                                                        |
| **Fix build architecture**                      | `canonicalEvidence.ts` at root level without hand-maintained `.js`             |
| **Refactor `evidenceBackedReportFormatter.ts`** | Consume existing types instead of creating new model                           |

### NOT AUTHORIZED

| Change                                                | Reason                                                        |
| ----------------------------------------------------- | ------------------------------------------------------------- |
| Create `CanonicalEvidenceRecord` as new domain entity | Duplicates existing types                                     |
| Add `raw_score` to scoring engine return              | Requires product decision on whether uncapped score is needed |
| Add `status` field                                    | No probe execution status model exists                        |
| Add `failure_reason` field                            | No failure vocabulary exists                                  |
| Add `confidence` as single canonical field            | Six different producers with different meanings               |
| Add `evidence_id` as new identity                     | Three existing identity concepts                              |
| Add `raw_response_hash`                               | `raw_evidence` provenance not proven                          |
| Add `claim_support`                                   | No claim concept exists                                       |
| Add `provider_coverage`                               | No coverage concept exists                                    |
| Add `public_report_gates`                             | Presentation policy, not evidence                             |

### REQUIRES EXPLICIT PRODUCT DECISION

| Decision                                       | Reason                          |
| ---------------------------------------------- | ------------------------------- |
| Which confidence producer is canonical?        | Six different producers         |
| What is the probe execution status vocabulary? | No status model exists          |
| What is the failure vocabulary?                | No failure model exists         |
| What does `evidence_id` identify?              | Three identity concepts exist   |
| Is `raw_evidence` the raw provider response?   | Provenance not proven           |
| What is a claim?                               | No claim concept exists         |
| What is provider coverage?                     | No coverage concept exists      |
| Is uncapped score required?                    | No product behavior requires it |
| What are the public report gate thresholds?    | No gate policy exists           |

---

## 9. Minimal Implementation Sequence

### Phase A: Build Architecture Repair

1. Remove `canonicalEvidence.ts`, `canonicalEvidence.js`, `canonicalResultAssembler.ts`, `canonicalEvidenceContract.test.ts`
2. Remove manual patch from `dist/index.js`
3. Rebuild shared package
4. Verify server can resolve `@aivis/shared-types` without manual artifacts

### Phase B: Existing Evidence/Projection Reuse

1. Document how `RawEvidence`, `CitationEvidence`, `EvidenceProof` cover all evidence concepts
2. Refactor `evidenceBackedReportFormatter.ts` to consume existing types
3. Add integration tests that verify the projection layer

### Phase C: Scoring Contract Exposure (If Required)

1. **Only if product requires uncapped score**: Add `uncapped_score` to `ScoringResult` return value
2. Update `audit_score_snapshots` to persist `uncapped_score`
3. Update API to expose `uncapped_score`

### Phase D: Citation Projection Wiring

1. **Only after producer trace**: Wire `CitationEvidence.source_url` and `quoted_text` to the public report
2. Verify the citation chain end-to-end

### Phase E: Public Report Integration

1. Replace `publicReportLinks.ts` score-band copy with `evidenceBackedReportFormatter.ts`
2. Verify the public report uses evidence-backed claims

### Phase F: End-to-End Runtime Verification

1. Run a real audit against `https://aivis.biz`
2. Verify the full audit → DB → API → public-report path
3. Verify provider availability, transport, and execution

---

## 10. End-to-End Validation Requirements

The validation path must be:

```
real user action
    ↓
authenticated request
    ↓
real API route
    ↓
real audit execution
    ↓
real provider call
    ↓
real evidence extraction
    ↓
real citation/evidence persistence
    ↓
real scoring
    ↓
real persisted score
    ↓
real API response
    ↓
real frontend rendering
    ↓
real public report
```

### Per-Stage Observable Evidence

| Stage                              | Observable Evidence                                             |
| ---------------------------------- | --------------------------------------------------------------- |
| Real user action                   | HTTP request with valid auth token                              |
| Real API route                     | Route handler executes, logs request                            |
| Real audit execution               | `audit_runs` row created with `status: 'processing'`            |
| Real provider call                 | HTTP request to OpenRouter/direct API, response logged          |
| Real evidence extraction           | `citation_ledger` row created with `raw_evidence`               |
| Real citation/evidence persistence | `audit_evidence` row created                                    |
| Real scoring                       | `ScoringResult` returned with `overall_score`, `score_cap`      |
| Real persisted score               | `audits.visibility_score` matches `ScoringResult.overall_score` |
| Real API response                  | JSON response includes `visibility_score`, `result.score_cap`   |
| Real frontend rendering            | React component renders score, evidence list                    |
| Real public report                 | HTML page renders with score, evidence-backed claims            |

### Forbidden

- No mocks
- No fabricated provider results
- No hardcoded scores
- No placeholder evidence
- No false-success states
- No inferred success from empty/non-empty payloads

---

## 11. Final Report Structure

### Established Architecture

```
Provider execution
    ↓
Evidence-producing domain objects (RawEvidence, CitationEvidence, EntityEvidence)
    ↓
citation_ledger [immutable evidence authority]
    ↓
score / audit persistence (audit_score_snapshots)
    ↓
read-model / API projections (EvidenceProof)
    ↓
public presentation (publicReportLinks.ts)
```

### Authoritative Sources

| Authority               | Location                                                           | Role                    |
| ----------------------- | ------------------------------------------------------------------ | ----------------------- |
| `citation_ledger`       | `server/db/migrations/026_unify_cite_ledger.sql`                   | Persistence authority   |
| `audit_evidence`        | `server/db/migrations/021_agentic_compliance_pipeline.sql`         | Persistence (secondary) |
| `audit_score_snapshots` | `server/db/migrations/030_score_snapshots_canonical_cite_refs.sql` | Score authority         |
| `ScoringResult`         | `server/src/services/scoringEngine.ts`                             | Score computation       |
| `EvidenceProof`         | `server/src/services/auditEvidenceService.ts`                      | Service projection      |

### Proven Data Flows

```
ProbeAIResult { engine, via, model, mentioned, cited, ... }
    ↓
citation_ledger { id, evidence_hash, ledger_hash, mentioned, cited, model, raw_evidence, ... }
    ↓
EvidenceProof { evidence_id, raw_evidence, confidence, extracted_at, ... }
    ↓
API response
    ↓
Frontend evidenceList { id, hash, observed_at, source_url, ... }
```

```
ScoringResult { overall_score, score_cap, score_cap_reason, hard_blockers, ... }
    ↓
audits.result (JSONB) { score_cap, score_cap_reason, ... }
    ↓
audit_score_snapshots { visibility_score, blocker_count, ... }
    ↓
API response
    ↓
Frontend scoreBreakdown
```

### Remaining Provenance Gaps

1. `blocker_count` — `hard_blockers.length` vs `contradictionReport.blocker_count` not traced
2. `cited_url` — producer chain not traced
3. `cited_passage` — producer chain not traced
4. `raw_evidence` — provenance not proven (may not be raw provider response)
5. `evidence_id` — three identity concepts exist, mapping not established

### Product Decisions Required

1. Which confidence producer is canonical?
2. What is the probe execution status vocabulary?
3. What is the failure vocabulary?
4. What does `evidence_id` identify?
5. Is `raw_evidence` the raw provider response?
6. What is a claim?
7. What is provider coverage?
8. Is uncapped score required?
9. What are the public report gate thresholds?

### Build Architecture Decision

The build issue is caused by adding `canonicalEvidence.ts` at root level without a hand-maintained `.js` counterpart. The fix is to remove `canonicalEvidence.ts` (recommended) or move it to `shared/src/`.

### Artifact Disposition

| Artifact                            | Disposition                                                 |
| ----------------------------------- | ----------------------------------------------------------- |
| `canonicalEvidence.ts`              | **REMOVE**                                                  |
| `canonicalResultAssembler.ts`       | **REMOVE**                                                  |
| `evidenceBackedReportFormatter.ts`  | **KEEP AS PROJECTION** (refactor to consume existing types) |
| `canonicalEvidenceContract.test.ts` | **REMOVE**                                                  |

### Authorized Changes

1. Remove `canonicalEvidence.ts`, `canonicalResultAssembler.ts`, `canonicalEvidenceContract.test.ts`
2. Remove manual patch from `dist/index.js`
3. Rebuild shared package
4. Refactor `evidenceBackedReportFormatter.ts` to consume existing types

### Unauthorized Changes

1. Create `CanonicalEvidenceRecord` as new domain entity
2. Add `raw_score`, `status`, `failure_reason`, `confidence`, `evidence_id`, `raw_response_hash`, `claim_support`, `provider_coverage`, `public_report_gates` to any canonical type
3. Modify `scoringEngine.ts` to expose `uncapped_score` (unless product requires it)
4. Replace `publicReportLinks.ts` with `evidenceBackedReportFormatter.ts` (until producer traces are complete)

### Minimal Implementation Sequence

**Phase A**: Build architecture repair (remove canonical artifacts, rebuild)
**Phase B**: Existing evidence/projection reuse (refactor `evidenceBackedReportFormatter.ts`)
**Phase C**: Scoring contract exposure (only if product requires uncapped score)
**Phase D**: Citation projection wiring (only after producer trace)
**Phase E**: Public report integration (only after Phase B-D complete)
**Phase F**: End-to-end runtime verification

### End-to-End Acceptance Criteria

1. Real audit against `https://aivis.biz` executes successfully
2. `citation_ledger` rows are created with valid `evidence_hash` and `ledger_hash`
3. `audit_score_snapshots` rows are created with valid `visibility_score` and `blocker_count`
4. API response includes `visibility_score`, `result.score_cap`, `result.score_cap_reason`
5. Frontend renders score, evidence list, and public report
6. Provider availability, transport, and execution are visible in the response
7. No mocks, no fabricated results, no hardcoded scores

### Final Recommendation

**What is the minimum amount of production code that should change to obtain the intended behavior without creating a second evidence authority or inventing unsupported semantics?**

**Answer:**

1. **Remove the proposed canonical artifacts** (`canonicalEvidence.ts`, `canonicalResultAssembler.ts`, `canonicalEvidenceContract.test.ts`) — they duplicate existing types and create a second evidence model.

2. **Fix the build architecture** — remove the manual patch from `dist/index.js` and rebuild the shared package.

3. **Refactor `evidenceBackedReportFormatter.ts`** to consume existing types (`RawEvidence`, `CitationEvidence`, `EvidenceProof`) rather than creating a new canonical model.

4. **Do NOT add any new canonical fields** until product decisions are made for:
   - `confidence` (which producer?)
   - `status` (what vocabulary?)
   - `failure_reason` (what vocabulary?)
   - `evidence_id` (which identity concept?)
   - `raw_response_hash` (is `raw_evidence` the raw response?)
   - `claim_support` (what is a claim?)
   - `provider_coverage` (what is coverage?)
   - `raw_score` (is uncapped score required?)
   - `public_report_gates` (what are the thresholds?)

5. **Do NOT modify `scoringEngine.ts`** to expose `uncapped_score` unless the product requires it.

6. **Do NOT replace `publicReportLinks.ts`** with `evidenceBackedReportFormatter.ts` until the producer traces for `cited_url` and `cited_passage` are complete.

**The minimum change boundary is: remove duplicates, fix build, refactor projection. Do not add new semantics.**

---

## Final Quality Statement

This phase has established:

1. **The repository's production architecture is already canonical** with `citation_ledger` as the explicit immutable evidence authority.

2. **The proposed `CanonicalEvidenceRecord` is not justified** as a new domain entity. It would duplicate existing types.

3. **5 provenance gaps remain** that must be closed before any implementation:
   - `blocker_count` provenance
   - `cited_url` producer chain
   - `cited_passage` producer chain
   - `raw_evidence` provenance
   - `evidence_id` identity concept

4. **9 product decisions are required** before any new canonical field can be added.

5. **The build architecture has a real defect** caused by adding `canonicalEvidence.ts` at root level without a hand-maintained `.js` counterpart.

6. **The minimum change boundary is: remove duplicates, fix build, refactor projection.** Do not add new semantics.

**No implementation changes are authorized.** The next phase should focus on:

1. Closing the 5 remaining provenance gaps
2. Making the 9 product decisions
3. Then implementing the minimal change boundary
