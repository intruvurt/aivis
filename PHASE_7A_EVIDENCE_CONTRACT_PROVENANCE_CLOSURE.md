# Phase 7A — Evidence & Contract Provenance Closure

## Executive Summary

This document traces exact provenance for every field Phase 7 claimed was "allowed to implement." The investigation reveals a **critical finding**: the repository already has a canonical evidence model. The proposed `CanonicalEvidenceRecord` would be a **second evidence model**, not a replacement.

**Key finding:** The repository's existing canonical evidence objects are:

- `RawEvidence` / `ScoredEvidence` / `Evidence` in `shared/types/evidence.ts`
- `CitationEvidence` in `shared/types/evidence.ts`
- `EntityEvidence` in `shared/types/evidence.ts`
- `EvidenceProof` in `server/src/services/auditEvidenceService.ts`

These are persisted in `audit_evidence` and `citation_ledger` tables.

---

## A. Existing Evidence Object — PROVEN

### A.1 Canonical Evidence Type Definition

**File:** `shared/types/evidence.ts`

```typescript
export interface RawEvidence {
  id: string;
  audit_id: string;
  type: EvidenceType;
  domain: EvidenceDomain;
  polarity: EvidencePolarity;
  context?: EvidenceContext;
  source: string;
  content: string;
  metadata?: Record<string, unknown>;
  provenance: EvidenceProvenance;
  extracted_at: string;
}

export interface ScoredEvidence extends RawEvidence {
  confidence?: number;
  impact_score?: number;
  category?: EvidenceType;
}

export interface CitationEvidence {
  quoted_text: string;
  source_url: string;
  surrounding_context: string;
  citation_type:
    "fact" | "definition" | "comparison" | "statistics" | "expertise";
  confidence: number;
  ai_surface?: "chatgpt" | "claude" | "perplexity" | "google_ai_mode";
}

export interface EntityEvidence {
  name: string;
  entity_type: string;
  canonical_id?: string;
  mentions: number;
  contexts: string[];
  confidence: number;
}
```

### A.2 EvidenceProvenance

```typescript
export interface EvidenceProvenance {
  extractor: "crawler" | "schema_parser" | "llm" | "embedding_model" | "manual";
  model?: string;
  version?: string;
  timestamp: string;
}
```

### A.3 EvidenceProof (Backend Service)

**File:** `server/src/services/auditEvidenceService.ts`

```typescript
export interface EvidenceProof {
  evidence_id: string;
  rule: string | null;
  selector: string | null;
  raw_evidence: string | null;
  confidence: number;
  extracted_at: string;
  brag_id: string | null;
  remediation_id: string | null;
  remediation_status: string | null;
}
```

### A.4 Evidence Construction Sites

| File                                                     | Line                           | Purpose                         |
| -------------------------------------------------------- | ------------------------------ | ------------------------------- |
| `server/src/evidenceUtils.ts`                            | 50, 71, 98, 162                | Evidence construction utilities |
| `server/src/services/auditEvidenceService.ts`            | 71, 78                         | Evidence proof retrieval        |
| `server/src/services/auditLifecycle.ts`                  | 4, 14, 18, 46                  | Audit lifecycle evidence        |
| `server/src/services/auditTemplateService.ts`            | 317, 613, 764                  | Template evidence               |
| `server/src/services/auditV2PostGenerationValidators.ts` | 168, 172                       | Post-generation validation      |
| `server/src/services/citeLedgerPipeline.ts`              | 24, 25                         | Citation ledger pipeline        |
| `server/src/controllers/citations.controllers.ts`        | 2779                           | Citation controller             |
| `server/src/controllers/entity.controllers.ts`           | 36, 50, 1069, 1224, 1270, 1586 | Entity controller               |

### A.5 Evidence Persistence

| Table             | Purpose                            |
| ----------------- | ---------------------------------- |
| `audit_evidence`  | Primary evidence store             |
| `citation_ledger` | Canonical immutable evidence store |

### A.6 Evidence API/Frontend

| Layer       | Field                        | Source                                                        |
| ----------- | ---------------------------- | ------------------------------------------------------------- |
| Backend API | `EvidenceProof.evidence_id`  | `audit_evidence.id` or `citation_ledger.evidence_hash`        |
| Backend API | `EvidenceProof.raw_evidence` | `audit_evidence.value_json` or `citation_ledger.raw_evidence` |
| Backend API | `EvidenceProof.confidence`   | `audit_evidence.confidence` or `citation_ledger.confidence`   |
| Backend API | `EvidenceProof.extracted_at` | `audit_evidence.created_at` or `citation_ledger.created_at`   |
| Frontend    | `evidenceList[].id`          | Maps to `evidence_id`                                         |
| Frontend    | `evidenceList[].hash`        | Maps to `evidence_hash`                                       |
| Frontend    | `evidenceList[].observed_at` | Maps to `extracted_at`                                        |

### A.7 Conclusion

**The repository already has a canonical evidence object.** The proposed `CanonicalEvidenceRecord` would be a **second evidence model**, not a replacement.

---

## B. Scoring Provenance — PROVEN

### B.1 Scoring Engine Return Contract

**File:** `server/src/services/scoringEngine.ts:382-395`

```typescript
return {
  overall_score: overallScore, // Post-cap score
  categories, // Per-category scores
  hard_blockers: hardBlockers, // Array of blocker descriptions
  score_cap: cap, // The cap value (79 or 59) or null
  score_cap_reason:
    cap !== null
      ? `avs-v3 hard-blocker: ${blockerCount} blocker(s) detected — composite capped at ${cap}`
      : null,
  citation_reason_codes: Array.from(citationReasonCodes),
  guidance_references: guideReferences,
  methodologyVersion: "2026.07",
};
```

### B.2 What Crosses the Function Boundary

| Field              | In Return? | Crosses Boundary?               |
| ------------------ | ---------- | ------------------------------- |
| `overall_score`    | ✅ Yes     | ✅ Yes                          |
| `score_cap`        | ✅ Yes     | ✅ Yes                          |
| `score_cap_reason` | ✅ Yes     | ✅ Yes                          |
| `hard_blockers`    | ✅ Yes     | ✅ Yes                          |
| `uncappedScore`    | ❌ No      | ❌ **NO** — local variable only |

### B.3 `raw_score` Verdict

**`raw_score` is UNPROVEN.** The `uncappedScore` is a local variable that does NOT cross the scoringEngine function boundary. To make `raw_score` available, the scoring engine must be modified to include it in the return value.

### B.4 `capped` Verdict

**`capped` is DERIVABLE.** `capped = score_cap !== null` can be computed from the existing return value.

### B.5 `blocker_count` Verdict

**`blocker_count` is DERIVABLE.** `blocker_count = hard_blockers.length` can be computed from the existing return value.

### B.6 `cap_reason` Verdict

**`cap_reason` is ESTABLISHED.** `score_cap_reason` is returned by the scoring engine. The canonical field can map directly.

### B.7 `final_score` Verdict

**`final_score` is ESTABLISHED.** `overall_score` is returned by the scoring engine. The canonical field can map directly.

---

## C. Citation Provenance — PARTIALLY PROVEN

### C.1 CitationEvidence Type

**File:** `shared/types/evidence.ts`

```typescript
export interface CitationEvidence {
  quoted_text: string;
  source_url: string;
  surrounding_context: string;
  citation_type:
    "fact" | "definition" | "comparison" | "statistics" | "expertise";
  confidence: number;
  ai_surface?: "chatgpt" | "claude" | "perplexity" | "google_ai_mode";
}
```

### C.2 What the Canonical Contract Claims

| Canonical Field | Claimed Source          | Proven?                                                                                         |
| --------------- | ----------------------- | ----------------------------------------------------------------------------------------------- |
| `cited_url`     | `ProbeWebResult.url`    | **UNPROVEN** — `ProbeWebResult.url` is the web search result URL, not necessarily the cited URL |
| `cited_passage` | `ProbeAIResult.excerpt` | **UNPROVEN** — `excerpt` is an extraction window, not necessarily the cited passage             |

### C.3 Verdict

**`cited_url` and `cited_passage` are UNPROVEN.** The mapping from `ProbeWebResult.url` and `ProbeAIResult.excerpt` to canonical citation fields requires explicit semantic mapping that has not been established.

---

## D. Failure Semantics — UNPROVEN

### D.1 `absenceReason` Values

The `absenceReason` field in `ProbeAIResult` can contain:

- "Brand not mentioned in response (heuristic fallback)"
- "AI probe failed, no response from model"
- "no response from engine"

**Finding:** `absenceReason` describes **why the brand was not found**, not **why the probe failed**. These are different domains.

### D.2 Verdict

**`failure_reason` is UNPROVEN.** The mapping from `absenceReason` to `failure_reason` is a semantic leap. `absenceReason` describes absence of evidence; `failure_reason` should describe execution failure.

---

## E. Confidence Semantics — UNPROVEN

### E.1 Confidence Producers

| Producer                      | Algorithm                    | Range | Meaning                               |
| ----------------------------- | ---------------------------- | ----- | ------------------------------------- |
| `ProbeAIResult.confidence`    | Heuristic or analysis prompt | 0-1   | Mention/citation detection confidence |
| `SSFREvidenceItem.confidence` | Scoring engine input         | 0-1   | Evidence extraction confidence        |
| `CitationEvidence.confidence` | Citation extraction          | 0-1   | Citation confidence                   |
| `EntityEvidence.confidence`   | Entity resolution            | 0-1   | Entity resolution confidence          |

**Finding:** `confidence` has **four different producers** with potentially different meanings. The canonical contract's single `confidence` field conflates them.

### E.2 Verdict

**`confidence` is UNPROVEN.** The canonical field cannot be populated without knowing which producer's confidence is being represented.

---

## F. Status Semantics — UNPROVEN

### F.1 Existing Status Fields

| Field                            | Type                                                                     | Source             |
| -------------------------------- | ------------------------------------------------------------------------ | ------------------ |
| `SSFREvidenceStatus`             | `'present' \| 'partial' \| 'missing' \| 'invalid'`                       | `scoringEngine.ts` |
| `EvidenceProvenance.extractor`   | `'crawler' \| 'schema_parser' \| 'llm' \| 'embedding_model' \| 'manual'` | `evidence.ts`      |
| `CitationEvidence.citation_type` | `'fact' \| 'definition' \| 'comparison' \| 'statistics' \| 'expertise'`  | `evidence.ts`      |

**Finding:** The repository has **no probe execution status model**. The proposed `status: 'success' \| 'failed' \| 'not_checked' \| 'timeout'` is a new semantic.

### F.2 Verdict

**`status` is NOT ESTABLISHED.** The proposed derivation `status = rawResponse.length > 0` is not a valid semantic mapping. The repository must establish its actual state vocabulary.

---

## G. Provider Naming — DUPLICATE IDENTIFIED

### G.1 Existing Fields

| Field                          | Meaning                           | Source              |
| ------------------------------ | --------------------------------- | ------------------- |
| `ProbeAIResult.engine`         | AI provider identifier            | `existenceProbe.ts` |
| `ProbeAIResult.via`            | Access mechanism                  | `existenceProbe.ts` |
| `ProbeAIResult.model`          | Model identifier                  | `existenceProbe.ts` |
| `EvidenceProvenance.extractor` | Evidence extractor type           | `evidence.ts`       |
| `EvidenceProvenance.model`     | Model used for extraction         | `evidence.ts`       |
| `CitationEvidence.ai_surface`  | AI surface that produced citation | `evidence.ts`       |

### G.2 Canonical Contract Claims

| Canonical Field | Claimed Source         | Issue                                   |
| --------------- | ---------------------- | --------------------------------------- |
| `provider_name` | `ProbeAIResult.engine` | **DUPLICATE** — same as `provider`      |
| `provider`      | `ProbeAIResult.engine` | **DUPLICATE** — same as `provider_name` |
| `transport`     | `ProbeAIResult.via`    | ✅ Distinct                             |
| `model_id`      | `ProbeAIResult.model`  | ✅ Distinct                             |

### G.3 Verdict

**`provider_name` and `provider` are DUPLICATE.** The canonical contract should have **one provider identity field**, not two. `transport` is separately defensible.

---

## H. Build Architecture — PROVEN

### H.1 Shared Package Structure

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

### H.2 Build Script Behavior

The `shared/scripts/build.cjs` script:

1. Compiles `.ts` files in `shared/src/` to `.js`
2. Copies root-level `.js` files to `dist/`
3. Does NOT compile root-level `.ts` files

### H.3 Issue Classification

| Issue                                | Classification          |
| ------------------------------------ | ----------------------- |
| `canonicalEvidence.ts` at root level | **SOURCE PLACEMENT**    |
| Manual `tsc` compilation             | **BUILD INCLUSION**     |
| Manual `dist/index.js` patch         | **BUILD SCRIPT DEFECT** |

### H.4 Verdict

The build issue is a **real engineering defect**. The fix should follow the existing shared-package build architecture.

---

## I. Corrected Authorization Matrix

Based on exact provenance tracing:

| Field                 | Disposition                   | Evidence                                                        |
| --------------------- | ----------------------------- | --------------------------------------------------------------- |
| `provider_name`       | **DUPLICATE**                 | Same source as `provider`                                       |
| `provider`            | **CONDITIONALLY ESTABLISHED** | Maps to `ProbeAIResult.engine`                                  |
| `transport`           | **ESTABLISHED**               | Maps to `ProbeAIResult.via`                                     |
| `model_id`            | **CONDITIONALLY ESTABLISHED** | Maps to `ProbeAIResult.model`                                   |
| `query`               | **CONDITIONALLY ESTABLISHED** | Maps to `ProbeResult.query`                                     |
| `timestamp`           | **CONDITIONALLY ESTABLISHED** | Maps to `ProbeResult.probed_at`                                 |
| `mentioned`           | **OBSERVED VALUE**            | `ProbeAIResult.mentioned` — semantics need producer trace       |
| `cited`               | **OBSERVED VALUE**            | `ProbeAIResult.cited` — semantics need producer trace           |
| `final_score`         | **ESTABLISHED**               | Maps to `ScoringResult.overall_score`                           |
| `cap_reason`          | **ESTABLISHED**               | Maps to `ScoringResult.score_cap_reason`                        |
| `capped`              | **DERIVABLE**                 | `score_cap !== null`                                            |
| `blocker_count`       | **DERIVABLE**                 | `hard_blockers.length`                                          |
| `raw_score`           | **UNPROVEN**                  | `uncappedScore` is local variable, does not cross boundary      |
| `status`              | **NOT ESTABLISHED**           | No probe execution status model exists                          |
| `failure_reason`      | **UNPROVEN**                  | `absenceReason` describes absence, not failure                  |
| `cited_url`           | **UNPROVEN**                  | `ProbeWebResult.url` is web result URL, not cited URL           |
| `cited_passage`       | **UNPROVEN**                  | `ProbeAIResult.excerpt` is extraction window, not cited passage |
| `confidence`          | **UNPROVEN**                  | Four different producers with different meanings                |
| `evidence_id`         | **UNRESOLVED**                | Identity semantics not established                              |
| `raw_response_hash`   | **UNRESOLVED**                | Content-addressed identity not established                      |
| `claim_support`       | **UNRESOLVED**                | Claim concept not defined                                       |
| `provider_coverage.*` | **UNRESOLVED**                | Coverage meaning not defined                                    |
| `public_report_gates` | **SEPARATE CONCERN**          | Not canonical evidence                                          |

---

## J. Critical Finding: Second Evidence Model Risk

### J.1 The Problem

The repository already has:

- `RawEvidence` / `ScoredEvidence` / `Evidence` in `shared/types/evidence.ts`
- `CitationEvidence` in `shared/types/evidence.ts`
- `EntityEvidence` in `shared/types/evidence.ts`
- `EvidenceProof` in `server/src/services/auditEvidenceService.ts`

These are persisted in `audit_evidence` and `citation_ledger` tables.

The proposed `CanonicalEvidenceRecord` would introduce a **second evidence model** that:

1. Duplicates existing fields (`provider_name` vs `provider`)
2. Conflates different meanings (`confidence` from four producers)
3. Introduces new semantics without established meaning (`status`, `failure_reason`)
4. Does not replace the existing model

### J.2 The Question

> **Does AiVIS already have a canonical evidence object, or are we attempting to manufacture one because the new contract expects one?**

**Answer:** AiVIS already has canonical evidence objects. The proposed `CanonicalEvidenceRecord` would be a second model.

### J.3 The Recommendation

Before any implementation:

1. **Determine whether the existing `RawEvidence` / `CitationEvidence` / `EntityEvidence` objects can be extended** to include the proposed canonical fields
2. **If extension is possible**, modify the existing types rather than creating new ones
3. **If extension is not possible**, document why the existing model is insufficient

---

## K. Implementation Sequence (Revised)

If and only if the product/methodology decisions are made, the implementation sequence should be:

### K.1 Immediate (No Decisions Required)

1. **Fix build architecture** — Ensure clean checkout reproduces artifacts
2. **Eliminate `provider_name` duplicate** — Use one provider identity field
3. **Derive `capped`** — From `score_cap !== null`
4. **Derive `blocker_count`** — From `hard_blockers.length`

### K.2 Requires Scoring Engine Modification

5. **Expose `raw_score`** — Add `uncapped_score` to `ScoringResult` return value

### K.3 Requires Product/Methodology Decisions

6. **Establish status vocabulary** — Define actual probe execution states
7. **Establish failure_reason semantics** — Define what constitutes a failure
8. **Establish cited_url semantics** — Define what URL is being cited
9. **Establish cited_passage semantics** — Define what passage is being cited
10. **Establish confidence semantics** — Define which producer's confidence
11. **Establish evidence_id semantics** — Define what receives stable identity
12. **Establish raw_response_hash semantics** — Define content-addressed identity
13. **Establish claim_support semantics** — Define claim concept
14. **Establish provider_coverage semantics** — Define coverage meaning
15. **Separate public_report_gates** — Keep publication policy separate

---

## Conclusion

Phase 7A has established:

1. **The repository already has canonical evidence objects** (`RawEvidence`, `CitationEvidence`, `EntityEvidence`, `EvidenceProof`). The proposed `CanonicalEvidenceRecord` would be a **second evidence model**.

2. **`raw_score` is UNPROVEN** — `uncappedScore` is a local variable that does not cross the scoringEngine function boundary.

3. **`status` is NOT ESTABLISHED** — No probe execution status model exists.

4. **`failure_reason` is UNPROVEN** — `absenceReason` describes absence, not failure.

5. **`cited_url` and `cited_passage` are UNPROVEN** — The mapping from `ProbeWebResult.url` and `ProbeAIResult.excerpt` to canonical citation fields requires explicit semantic mapping.

6. **`confidence` is UNPROVEN** — Four different producers with different meanings.

7. **`provider_name` and `provider` are DUPLICATE** — Same source, different names.

8. **`final_score`, `cap_reason`, `capped`, `blocker_count` are ESTABLISHED or DERIVABLE** — From existing `ScoringResult`.

9. **`transport` is ESTABLISHED** — From `ProbeAIResult.via`.

10. **The build issue is a real engineering defect** — Source placement and build script defect.

**No implementation changes are authorized.** The next phase should focus on:

1. Determining whether the existing evidence model can be extended
2. Making the product/methodology decisions for the unproven fields
3. Fixing the build architecture

The biggest success of Phase 7A is not that it found fields to implement. It found **that the repository already has a canonical evidence model, and the proposed contract would create a second one**.
