# Phase 10 — Authority Closure, Projection Boundary & Build Architecture Decision Gate

## Executive Finding

The repository's production architecture is **already canonical** with clear separation between:

- **Persistence authority**: `citation_ledger` (migration 026) — explicitly declared "single immutable evidence source of truth"
- **Domain representations**: `RawEvidence`, `CitationEvidence`, `EntityEvidence`, `EvidenceProof` — typed projections
- **Score authority**: `ScoringResult` + `audit_score_snapshots` — persisted score metadata

The proposed `CanonicalEvidenceRecord` is **NOT needed** as a new domain entity. The correct architectural decision is to **reuse existing authority** rather than create a second model. The proposed artifacts should be **eliminated or redefined as projections**.

---

## 1. Citation Ledger Identity Closure

### 1.1 Identity Fields

| Field                           | Type | Generation                                                 | Input                    | Meaning               |
| ------------------------------- | ---- | ---------------------------------------------------------- | ------------------------ | --------------------- |
| `citation_ledger.id`            | UUID | `gen_random_uuid()`                                        | None                     | Database row identity |
| `citation_ledger.evidence_hash` | TEXT | `encode(digest(raw_evidence, 'sha256'), 'hex')`            | `raw_evidence`           | Content identity      |
| `citation_ledger.ledger_hash`   | TEXT | `encode(digest(jsonb_build_object(...), 'sha256'), 'hex')` | Canonicalized row fields | Ledger row identity   |

### 1.2 Hash Computation

**File:** `server/src/lib/citeLedgerPipeline.ts`

```typescript
export function computeEvidenceHash(rawEvidence: string): string {
  return createHash("sha256").update(rawEvidence, "utf8").digest("hex");
}

export function computeLedgerHash(
  row: Omit<CiteLedgerInsert, "ledger_hash">,
): string {
  const canonical = JSON.stringify(row, Object.keys(row).sort());
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}
```

### 1.3 Identity Verdict

| Field                           | Classification  | Evidence                                       |
| ------------------------------- | --------------- | ---------------------------------------------- |
| `citation_ledger.id`            | **ESTABLISHED** | Database row identity, UUID, stable            |
| `citation_ledger.evidence_hash` | **ESTABLISHED** | Content-addressed SHA-256 of `raw_evidence`    |
| `citation_ledger.ledger_hash`   | **ESTABLISHED** | Content-addressed SHA-256 of canonicalized row |

**Finding:** The repository has **three distinct identity concepts**. The proposed `evidence_id` is **UNRESOLVED** — it could map to any of these three, but the mapping is not established.

---

## 2. Raw Provider Response → raw_evidence Closure

### 2.1 `raw_evidence` Provenance

**File:** `server/src/services/citeLedgerService.ts:971`

```typescript
const rawEvidence = String(input.raw_evidence || "").trim();
if (!rawEvidence) {
  throw new Error("citation_ledger raw_evidence is required");
}
```

**Finding:** `raw_evidence` is the value passed to the ledger service via `input.raw_evidence`. It is **not necessarily the raw provider response**. It could be:

- Normalized evidence
- Extracted evidence
- Serialized evidence
- Citation text
- Transformed response
- Concatenated evidence

### 2.2 Hash Chain

```
input.raw_evidence (unknown provenance)
    ↓
citation_ledger.raw_evidence (persisted)
    ↓
SHA-256
    ↓
citation_ledger.evidence_hash
```

### 2.3 Verdict

**`raw_response_hash` is UNRESOLVED.** The proposed field assumes `raw_evidence` is the raw provider response. This is not proven. If `raw_evidence` is normalized or transformed, then `evidence_hash` does NOT satisfy the raw-response hash requirement.

---

## 3. CitationEvidence Producer/Persistence Closure

### 3.1 `CitationEvidence` Definition

**File:** `shared/types/evidence.ts:175-186`

```typescript
export interface CitationEvidence {
  quoted_text: string; // ← Cited passage
  source_url: string; // ← Cited URL
  surrounding_context: string;
  citation_type:
    "fact" | "definition" | "comparison" | "statistics" | "expertise";
  confidence: number;
  ai_surface?: "chatgpt" | "claude" | "perplexity" | "google_ai_mode";
}
```

### 3.2 Citation Chain

```
Provider Response
    ↓
Analysis Prompt (existenceProbe.ts)
    ↓
ProbeAIResult { cited, excerpt, ... }
    ↓
citation_ledger { cited, context, raw_evidence, ... }
    ↓
API
    ↓
Frontend (evidenceList[].source_url)
```

### 3.3 Verdict

**`CitationEvidence` is LIKELY the authoritative citation representation**, pending producer/persistence proof. The fields `quoted_text` and `source_url` map to the proposed `cited_passage` and `cited_url`.

**The proposed `cited_url` and `cited_passage` are LIKELY DUPLICATES** of `CitationEvidence.source_url` and `CitationEvidence.quoted_text`, pending producer trace.

---

## 4. Mention / Citation Semantics

### 4.1 `mentioned` Producer

**File:** `server/src/services/existenceProbe.ts`

For AI probes:

1. Raw response is sent to analysis prompt (`google/gemini-2.5-flash-lite`)
2. Analysis returns JSON with `mentioned: boolean`
3. If analysis fails, `heuristicFromRaw()` checks if brand name appears in response

For web probes:

1. `checkWebSearchPresence()` returns `presence.found`
2. `webResultFromPresence()` maps to `mentioned: presence.found`

### 4.2 `cited` Producer

For AI probes:

- Analysis prompt returns `cited: boolean`
- `cited` means "the AI response cited the brand with a URL"

For web probes:

- `cited = mentioned && position !== null && position <= 3`

### 4.3 Verdict

**`mentioned` and `cited` are OBSERVED VALUES** with defined producers. Their semantics are **implementation-defined**, not normatively defined. The canonical contract can preserve the booleans but should not promote them to methodology claims.

---

## 5. Confidence Semantics

### 5.1 Confidence Producers

| Producer                         | File                | Algorithm                    | Range | Meaning                               |
| -------------------------------- | ------------------- | ---------------------------- | ----- | ------------------------------------- |
| `ProbeAIResult.confidence`       | `existenceProbe.ts` | Analysis prompt or heuristic | 0-1   | Mention/citation detection confidence |
| `SSFREvidenceItem.confidence`    | `scoringEngine.ts`  | Caller-provided              | 0-1   | Evidence extraction confidence        |
| `CitationEvidence.confidence`    | `evidence.ts`       | Citation extraction          | 0-1   | Citation confidence                   |
| `EntityEvidence.confidence`      | `evidence.ts`       | Entity resolution            | 0-1   | Entity resolution confidence          |
| `citation_ledger.confidence`     | DB                  | NUMERIC(4,3)                 | 0-1   | Persisted citation confidence         |
| `citation_hit_checks.confidence` | DB                  | NUMERIC(5,2)                 | 0-100 | Persisted hit confidence              |

### 5.2 Verdict

**There is NO single canonical confidence concept.** The repository has **six different confidence producers** with different meanings and ranges. The canonical contract's single `confidence` field would **conflate** these.

**`confidence` is UNPROVEN** as a single canonical field.

---

## 6. Status / Failure / Absence Closure

### 6.1 Existing Fields

| Field                            | Type                                                                     | Source                                | Meaning                    |
| -------------------------------- | ------------------------------------------------------------------------ | ------------------------------------- | -------------------------- |
| `SSFREvidenceStatus`             | `'present' \| 'partial' \| 'missing' \| 'invalid'`                       | `scoringEngine.ts`                    | Evidence extraction status |
| `EvidenceProvenance.extractor`   | `'crawler' \| 'schema_parser' \| 'llm' \| 'embedding_model' \| 'manual'` | `evidence.ts`                         | Extractor type             |
| `CitationEvidence.citation_type` | `'fact' \| 'definition' \| 'comparison' \| 'statistics' \| 'expertise'`  | `evidence.ts`                         | Citation type              |
| `ProbeAIResult.absenceReason`    | `string?`                                                                | `existenceProbe.ts`                   | Why brand was not found    |
| `discovery_threads.status`       | `'queued' \| 'drafted' \| 'approved' \| 'rejected' \| 'posted'`          | `021_agentic_compliance_pipeline.sql` | Thread status              |
| `agent_posts.status`             | `'published' \| 'deleted' \| 'failed'`                                   | `021_agentic_compliance_pipeline.sql` | Post status                |
| `evidence_drafts.review_state`   | `'pending' \| 'approved' \| 'rejected'`                                  | `021_agentic_compliance_pipeline.sql` | Review state               |

### 6.2 `rawResponse.length > 0` Semantic Test

**Question:** Does `rawResponse.length > 0` have any legitimate semantic relationship to execution success/status?

**Answer:** **NO.** An empty response could mean timeout, error, or unavailable. A non-empty response could mean valid answer or error message in body.

### 6.3 Verdict

**`status` is NOT ESTABLISHED.** The repository has no probe execution status model. The proposed `status: 'success' \| 'failed' \| 'not_checked' \| 'timeout'` is a **NEW PRODUCT REQUIREMENT**.

**`failure_reason` is UNPROVEN.** `absenceReason` describes absence, not failure.

---

## 7. Score Provenance Closure

### 7.1 Score Lineage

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

### 7.2 `audit_score_snapshots` Schema

**File:** `server/db/migrations/030_score_snapshots_canonical_cite_refs.sql`

| Column                 | Type    | Source                                     |
| ---------------------- | ------- | ------------------------------------------ |
| `audit_id`             | UUID    | FK to audits                               |
| `visibility_score`     | INTEGER | From `ScoringResult.overall_score`         |
| `blocker_count`        | INTEGER | From `contradictionReport?.blocker_count`  |
| `execution_class`      | TEXT    | From `analysis_integrity.execution_class`  |
| `information_gain`     | NUMERIC | From `geo_signal_profile.information_gain` |
| `contradiction_status` | TEXT    | From `contradiction_report.status`         |

### 7.3 Score Authority Verdict

| Field           | Persisted Authority                                                  | API Exposed? |
| --------------- | -------------------------------------------------------------------- | ------------ |
| `final_score`   | `audits.visibility_score` + `audit_score_snapshots.visibility_score` | ✅ Yes       |
| `blocker_count` | `audit_score_snapshots.blocker_count`                                | ✅ Yes       |
| `cap`           | `audits.result.score_cap` (JSONB)                                    | ✅ Yes       |
| `cap_reason`    | `audits.result.score_cap_reason` (JSONB)                             | ✅ Yes       |
| `raw_score`     | **NOT PERSISTED**                                                    | ❌ No        |

### 7.4 `blocker_count` Provenance

**File:** `server/src/services/auditPersistenceService.ts:155`

```typescript
Number(contradictionReport?.blocker_count || 0),
```

**Finding:** `audit_score_snapshots.blocker_count` is populated from `contradictionReport?.blocker_count`, NOT from `hard_blockers.length`. These may be different values.

**The chain `hard_blockers → blocker_count → audit_score_snapshots.blocker_count` is NOT proven.**

---

## 8. Provider / Engine / Transport / Model Closure

### 8.1 Existing Fields

| Field                                | Type                                                                     | Source                                | Meaning                           |
| ------------------------------------ | ------------------------------------------------------------------------ | ------------------------------------- | --------------------------------- |
| `ProbeAIResult.engine`               | `'chatgpt' \| 'claude' \| 'google_ai' \| 'perplexity' \| 'xai' \| 'glm'` | `existenceProbe.ts:35-50`             | AI provider identifier            |
| `ProbeAIResult.via`                  | `'direct' \| 'openrouter'`                                               | `existenceProbe.ts:35-50`             | Access mechanism                  |
| `ProbeAIResult.model`                | `string`                                                                 | `existenceProbe.ts:35-50`             | Model identifier                  |
| `EvidenceProvenance.extractor`       | `'crawler' \| 'schema_parser' \| 'llm' \| 'embedding_model' \| 'manual'` | `evidence.ts:14-18`                   | Evidence extractor type           |
| `EvidenceProvenance.model`           | `string?`                                                                | `evidence.ts:14-18`                   | Model used for extraction         |
| `CitationEvidence.ai_surface`        | `'chatgpt' \| 'claude' \| 'perplexity' \| 'google_ai_mode'`              | `evidence.ts:175-186`                 | AI surface that produced citation |
| `citation_ledger.model`              | `TEXT`                                                                   | `026_unify_cite_ledger.sql`           | Model identifier (persisted)      |
| `citation_hit_checks.model_provider` | `TEXT`                                                                   | `021_agentic_compliance_pipeline.sql` | Model provider (persisted)        |

### 8.2 Configuration Authority

| Source                  | File                                          | Authority                                                 |
| ----------------------- | --------------------------------------------- | --------------------------------------------------------- |
| `PROBE_PROVIDERS`       | `server/src/services/existenceProbe.ts:35-50` | **AUTHORITATIVE** — actual probe execution                |
| `RUNTIME_MODEL_PROFILE` | `server/src/config/runtimeModelProfile.ts`    | **LEGACY** — logged at startup but NOT consumed by probes |

### 8.3 Verdict

**`provider_name` and `provider` are DUPLICATE.** Both map to `ProbeAIResult.engine`. The canonical contract should have **one provider identity field**.

**`transport` is ESTABLISHED** — maps to `ProbeAIResult.via`.

**`model_id` is ESTABLISHED** — maps to `ProbeAIResult.model` or `citation_ledger.model`.

---

## 9. Existing Evidence Model Relationship Map

### 9.1 Object Classification

| Object                  | Role                                        | Authority Level |
| ----------------------- | ------------------------------------------- | --------------- |
| `RawEvidence`           | Domain representation                       | TypeScript type |
| `ScoredEvidence`        | Domain representation (extends RawEvidence) | TypeScript type |
| `Evidence`              | Legacy alias (extends RawEvidence)          | TypeScript type |
| `CitationEvidence`      | Domain representation (citation-specific)   | TypeScript type |
| `EntityEvidence`        | Domain representation (entity-specific)     | TypeScript type |
| `EvidenceProof`         | Backend service projection                  | Service type    |
| `SSFREvidenceItem`      | Scoring engine input                        | TypeScript type |
| `citation_ledger`       | **Persistence authority**                   | Database table  |
| `audit_evidence`        | Persistence (secondary)                     | Database table  |
| `audit_score_snapshots` | Score authority                             | Database table  |

### 9.2 Relationship Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                    PRODUCTION-AUTHORITATIVE                      │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  RawEvidence ──extends──> ScoredEvidence ──extends──> Evidence  │
│       │                        │                              │
│       ↓                        ↓                              │
│  audit_evidence table    (scoring pipeline)                    │
│                                                                  │
│  CitationEvidence ──────────────> citation_ledger table          │
│  EntityEvidence ───────────────> entity tables                  │
│  EvidenceProof ────────────────> (projection from above)         │
│  SSFREvidenceItem ─────────────> (in-memory, scoring input)     │
│                                                                  │
│  audit_score_snapshots ────────> (score authority)              │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### 9.3 Authority Hierarchy

```
citation_ledger (PERSISTENCE AUTHORITY)
    ↓
EvidenceProof (SERVICE PROJECTION)
    ↓
API
    ↓
Frontend evidenceList
```

---

## 10. Frontend Provenance Closure

### 10.1 Frontend Evidence Fields

**File:** `client/src/pages/AuditReport.tsx`

```typescript
evidenceList?: Array<{
  id: string;           // ← EvidenceProof.evidence_id
  type: string;         // ← EvidenceType
  confidence?: number | string;
  source_url?: string;  // ← citation_ledger.source_url or ProbeWebResult.url
  source_kind?: string;
  hash?: string;        // ← citation_ledger.evidence_hash
  observed_at?: string; // ← EvidenceProof.extracted_at
  notes?: string;
}>;
```

### 10.2 Field Provenance

| Frontend Field | Backend Source                                                                                | Meaning                                |
| -------------- | --------------------------------------------------------------------------------------------- | -------------------------------------- |
| `id`           | `EvidenceProof.evidence_id` → `audit_evidence.evidence_id` or `citation_ledger.evidence_hash` | Evidence identifier                    |
| `hash`         | `citation_ledger.evidence_hash`                                                               | Content hash (SHA-256 of raw_evidence) |
| `observed_at`  | `EvidenceProof.extracted_at` → `created_at`                                                   | Observation timestamp                  |

### 10.3 Verdict

**The frontend already receives evidence fields.** The proposed canonical contract would add fields that are either DUPLICATES or NEW SEMANTICS.

---

## 11. Public Report Projection Boundary

### 11.1 Current Public Report Sources

| Source                    | File                                       | Type                            |
| ------------------------- | ------------------------------------------ | ------------------------------- |
| `generateShareMessage()`  | `server/src/services/publicReportLinks.ts` | Score-band-driven template copy |
| `generateReportSummary()` | `server/src/services/publicReportLinks.ts` | Score-band-driven template copy |
| `generateHeadline()`      | `server/src/services/publicReportLinks.ts` | Score-band-driven template copy |

### 11.2 `evidenceBackedReportFormatter.ts` Classification

**File:** `server/src/services/evidenceBackedReportFormatter.ts`

**Classification:** **KEEP BUT REDEFINE AS PROJECTION.** This file is a presentation/read-model layer. It should consume existing evidence types (`RawEvidence`, `CitationEvidence`, `EvidenceProof`) rather than creating a new canonical model.

### 11.3 Verdict

**The public report currently uses score-band-driven template copy.** The `evidenceBackedReportFormatter.ts` can legitimately exist as a **presentation/read-model layer** without becoming a second evidence authority.

---

## 12. Canonical Contract Decision

### 12.1 Decision Matrix

| Question                                          | Answer                    | Evidence                                                                                                                      |
| ------------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **A. New domain entity required?**                | **NO**                    | Existing types (`RawEvidence`, `CitationEvidence`, `EntityEvidence`, `EvidenceProof`) cover all evidence concepts             |
| **B. New persistence authority required?**        | **NO**                    | `citation_ledger` is explicitly declared the single immutable evidence source of truth                                        |
| **C. Read-model projection required?**            | **YES**                   | The public report needs evidence-backed presentation, not a new domain model                                                  |
| **D. Adapter/assembler required?**                | **YES**                   | A read-model assembler can consume existing types and produce presentation data                                               |
| **E. Existing evidence types require extension?** | **INSUFFICIENT EVIDENCE** | Some proposed fields (`status`, `failure_reason`, `claim_support`) may require extension, but this requires product decisions |

### 12.2 Architecture Decision

**The proposed `CanonicalEvidenceRecord` should NOT be created as a new domain entity.** Instead:

1. **Reuse `citation_ledger`** as the persistence authority
2. **Reuse `RawEvidence` / `CitationEvidence`** as domain representations
3. **Reuse `EvidenceProof`** as the service projection
4. **Create a read-model assembler** that consumes existing types and produces presentation data
5. **Make product decisions** for fields that require extension

---

## 13. Proposed Canonical Artifacts Disposition

| Artifact                                               | Disposition                         | Evidence                                                                       |
| ------------------------------------------------------ | ----------------------------------- | ------------------------------------------------------------------------------ |
| `shared/canonicalEvidence.ts`                          | **REMOVE**                          | Duplicates existing types (`RawEvidence`, `CitationEvidence`, `EvidenceProof`) |
| `server/src/services/canonicalResultAssembler.ts`      | **REMOVE**                          | Not needed — existing types cover all concepts                                 |
| `server/src/services/evidenceBackedReportFormatter.ts` | **KEEP BUT REDEFINE AS PROJECTION** | Valid presentation layer, but should consume existing types                    |
| `server/src/tests/canonicalEvidenceContract.test.ts`   | **REMOVE**                          | Tests a duplicate model                                                        |

---

## 14. Build Architecture Forensics

### 14.1 Current State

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

### 14.2 Build Script Behavior

The `shared/scripts/build.cjs` script:

1. Compiles `.ts` files in `shared/src/` to `.js`
2. Copies root-level `.js` files to `dist/`
3. Does NOT compile root-level `.ts` files

### 14.3 Issue Classification

| Issue                                | Classification          |
| ------------------------------------ | ----------------------- |
| `canonicalEvidence.ts` at root level | **SOURCE PLACEMENT**    |
| Manual `tsc` compilation             | **BUILD INCLUSION**     |
| Manual `dist/index.js` patch         | **BUILD SCRIPT DEFECT** |

### 14.4 Verdict

The build issue is a **real engineering defect** independent of the canonical contract. The fix should follow the existing shared-package build architecture.

---

## 15. Implementation Readiness Matrix

| Field                 | Classification          | Source                               | Persisted                                 | Exposed | Projection | Product Decision | Confidence | Status                                 |
| --------------------- | ----------------------- | ------------------------------------ | ----------------------------------------- | ------- | ---------- | ---------------- | ---------- | -------------------------------------- |
| `provider`            | ESTABLISHED             | `ProbeAIResult.engine`               | ✅ `citation_ledger.model`                | ✅ Yes  | ✅ Yes     | No               | HIGH       | **READY**                              |
| `provider_name`       | DUPLICATE               | Same as `provider`                   | —                                         | —       | —          | No               | HIGH       | **DUPLICATE**                          |
| `transport`           | ESTABLISHED             | `ProbeAIResult.via`                  | ❌ No                                     | ❌ No   | ✅ Yes     | No               | HIGH       | **READY**                              |
| `model_id`            | ESTABLISHED             | `ProbeAIResult.model`                | ✅ `citation_ledger.model`                | ✅ Yes  | ✅ Yes     | No               | HIGH       | **READY**                              |
| `query`               | ESTABLISHED             | `ProbeResult.query`                  | ✅ `scan_queries.query`                   | ✅ Yes  | ✅ Yes     | No               | HIGH       | **READY**                              |
| `timestamp`           | ESTABLISHED             | `ProbeResult.probed_at`              | ✅ `citation_ledger.created_at`           | ✅ Yes  | ✅ Yes     | No               | HIGH       | **READY**                              |
| `mentioned`           | OBSERVED VALUE          | `ProbeAIResult.mentioned`            | ✅ `citation_ledger.mentioned`            | ✅ Yes  | ✅ Yes     | No               | HIGH       | **READY**                              |
| `cited`               | OBSERVED VALUE          | `ProbeAIResult.cited`                | ✅ `citation_ledger.cited`                | ✅ Yes  | ✅ Yes     | No               | HIGH       | **READY**                              |
| `cited_url`           | LIKELY DUPLICATE        | `CitationEvidence.source_url`        | ✅ `sources.url`                          | ✅ Yes  | ✅ Yes     | No               | MEDIUM     | **NOT READY** (pending producer trace) |
| `cited_passage`       | LIKELY DUPLICATE        | `CitationEvidence.quoted_text`       | ✅ `citation_ledger.raw_evidence`         | ✅ Yes  | ✅ Yes     | No               | MEDIUM     | **NOT READY** (pending producer trace) |
| `confidence`          | CONFLICTING SEMANTICS   | Six different producers              | ✅ Various                                | ✅ Yes  | ❌ No      | **YES**          | HIGH       | **PRODUCT DECISION REQUIRED**          |
| `final_score`         | ESTABLISHED             | `ScoringResult.overall_score`        | ✅ `audits.visibility_score`              | ✅ Yes  | ✅ Yes     | No               | HIGH       | **READY**                              |
| `raw_score`           | UNPROVEN                | `uncappedScore` (local var)          | ❌ No                                     | ❌ No   | ❌ No      | **YES**          | HIGH       | **BLOCKED**                            |
| `capped`              | DERIVABLE               | `score_cap !== null`                 | ✅ `audits.result.score_cap`              | ✅ Yes  | ✅ Yes     | No               | HIGH       | **READY**                              |
| `cap_reason`          | ESTABLISHED             | `ScoringResult.score_cap_reason`     | ✅ `audits.result.score_cap_reason`       | ✅ Yes  | ✅ Yes     | No               | HIGH       | **READY**                              |
| `blocker_count`       | DERIVABLE               | `hard_blockers.length`               | ✅ `audit_score_snapshots.blocker_count`  | ✅ Yes  | ✅ Yes     | No               | MEDIUM     | **READY** (with caveat)                |
| `status`              | NEW PRODUCT REQUIREMENT | None                                 | ❌ No                                     | ❌ No   | ❌ No      | **YES**          | HIGH       | **PRODUCT DECISION REQUIRED**          |
| `failure_reason`      | UNPROVEN                | `absenceReason` (different domain)   | ❌ No                                     | ❌ No   | ❌ No      | **YES**          | HIGH       | **PRODUCT DECISION REQUIRED**          |
| `evidence_id`         | UNRESOLVED              | Three possible identity concepts     | ✅ `citation_ledger.id` / `evidence_hash` | ✅ Yes  | ✅ Yes     | **YES**          | HIGH       | **PRODUCT DECISION REQUIRED**          |
| `raw_response_hash`   | UNRESOLVED              | `raw_evidence` provenance not proven | ✅ `citation_ledger.evidence_hash`        | ✅ Yes  | ✅ Yes     | **YES**          | HIGH       | **PRODUCT DECISION REQUIRED**          |
| `claim_support`       | NEW PRODUCT REQUIREMENT | None                                 | ❌ No                                     | ❌ No   | ❌ No      | **YES**          | HIGH       | **PRODUCT DECISION REQUIRED**          |
| `provider_coverage.*` | NEW PRODUCT REQUIREMENT | None                                 | ❌ No                                     | ❌ No   | ❌ No      | **YES**          | HIGH       | **PRODUCT DECISION REQUIRED**          |
| `public_report_gates` | SEPARATE CONCERN        | None                                 | ❌ No                                     | ❌ No   | ✅ Yes     | **YES**          | HIGH       | **PRODUCT DECISION REQUIRED**          |

---

## 16. Final Architectural Decision

### Established Facts

1. `citation_ledger` is explicitly declared the single immutable evidence source of truth (migration 026).
2. `RawEvidence`, `CitationEvidence`, `EntityEvidence`, `EvidenceProof` are domain representations.
3. `ScoringResult` and `audit_score_snapshots` are score authorities.
4. `ProbeAIResult.engine`, `via`, `model` are the authoritative provider/transport/model fields.
5. `ProbeAIResult.mentioned` and `cited` are observed values with defined producers.
6. `citation_ledger.evidence_hash` is SHA-256 of `raw_evidence`.
7. `citation_ledger.ledger_hash` is SHA-256 of canonicalized row fields.
8. `audit_score_snapshots.blocker_count` is persisted and exposed via API.
9. `audits.result.score_cap` and `score_cap_reason` are persisted and exposed via API.
10. The frontend already receives `id`, `hash`, `observed_at` as separate fields.

### Unresolved Facts

1. Whether `raw_evidence` equals the raw provider response.
2. Whether `evidence_hash` satisfies the raw-response hash requirement.
3. Whether `hard_blockers.length` equals `audit_score_snapshots.blocker_count`.
4. Whether `CitationEvidence` is the authoritative citation representation (pending producer trace).
5. Whether `evidence_id` should map to `id`, `evidence_hash`, or `ledger_hash`.
6. Whether a canonical `confidence` concept exists.
7. Whether a canonical `status` concept is required.
8. Whether `failure_reason` is distinct from `absenceReason`.

### Existing Authorities

| Authority               | Location                                                           | Role                    |
| ----------------------- | ------------------------------------------------------------------ | ----------------------- |
| `citation_ledger`       | `server/db/migrations/026_unify_cite_ledger.sql`                   | Persistence authority   |
| `audit_evidence`        | `server/db/migrations/021_agentic_compliance_pipeline.sql`         | Persistence (secondary) |
| `audit_score_snapshots` | `server/db/migrations/030_score_snapshots_canonical_cite_refs.sql` | Score authority         |
| `ScoringResult`         | `server/src/services/scoringEngine.ts`                             | Score computation       |
| `EvidenceProof`         | `server/src/services/auditEvidenceService.ts`                      | Service projection      |

### Projection Boundaries

| Projection                         | Source                               | Consumer      |
| ---------------------------------- | ------------------------------------ | ------------- |
| `EvidenceProof`                    | `audit_evidence` + `citation_ledger` | API           |
| `evidenceList` (frontend)          | `EvidenceProof`                      | UI            |
| `evidenceBackedReportFormatter.ts` | Should consume existing types        | Public report |

### Duplicate / Redundant Concepts

| Concept                             | Duplicate Of                                         | Disposition   |
| ----------------------------------- | ---------------------------------------------------- | ------------- |
| `provider_name`                     | `provider`                                           | **ELIMINATE** |
| `CanonicalEvidenceRecord`           | `RawEvidence` + `CitationEvidence` + `EvidenceProof` | **ELIMINATE** |
| `canonicalResultAssembler.ts`       | Existing types                                       | **ELIMINATE** |
| `canonicalEvidenceContract.test.ts` | Tests duplicate model                                | **ELIMINATE** |

### Missing Domain Concepts

| Concept                         | Status                      |
| ------------------------------- | --------------------------- |
| Canonical `status`              | **NEW PRODUCT REQUIREMENT** |
| Canonical `failure_reason`      | **NEW PRODUCT REQUIREMENT** |
| Canonical `claim_support`       | **NEW PRODUCT REQUIREMENT** |
| Canonical `provider_coverage`   | **NEW PRODUCT REQUIREMENT** |
| Canonical `public_report_gates` | **NEW PRODUCT REQUIREMENT** |

### New Product Requirements

1. **Status vocabulary** — Define probe execution states (`success`, `failed`, `not_checked`, `timeout`)
2. **Failure vocabulary** — Define failure reasons distinct from `absenceReason`
3. **Claim support semantics** — Define what `claim_support` means
4. **Provider coverage semantics** — Define what `provider_coverage` means
5. **Public report gate policy** — Define gate thresholds and conditions
6. **Evidence identity semantics** — Define what `evidence_id` identifies
7. **Raw response hashing** — Define whether `raw_response_hash` is needed

### Build Architecture Findings

1. `canonicalEvidence.ts` is at root level, not in `shared/src/`
2. Build script does NOT compile root-level `.ts` files
3. Manual `tsc` compilation was used to create `canonicalEvidence.js`
4. Manual patch was applied to `dist/index.js`
5. The build issue is a **real engineering defect** independent of the canonical contract

### Implementation Gate

#### READY (8 fields)

`provider`, `transport`, `model_id`, `query`, `timestamp`, `final_score`, `cap_reason`, `capped`, `mentioned`, `cited`

#### NOT READY (2 fields)

`cited_url`, `cited_passage` — pending producer trace to confirm they are duplicates of `CitationEvidence` fields

#### BLOCKED (1 field)

`raw_score` — requires modifying `scoringEngine.ts` to expose `uncapped_score`

#### DUPLICATE (1 field)

`provider_name` — duplicate of `provider`

#### PRODUCT DECISION REQUIRED (8 fields)

`confidence`, `status`, `failure_reason`, `evidence_id`, `raw_response_hash`, `claim_support`, `provider_coverage.*`, `public_report_gates`

### Recommended Next Phase

**Phase 11 — Build Architecture Fix & Existing Model Reuse Decision**

This phase should:

1. **Fix the build architecture** — Move `canonicalEvidence.ts` to `shared/src/` or modify build script to compile root-level `.ts` files
2. **Eliminate the proposed canonical contract** — Remove `canonicalEvidence.ts`, `canonicalResultAssembler.ts`, `canonicalEvidenceContract.test.ts`
3. **Reuse existing types** — Document how `RawEvidence`, `CitationEvidence`, `EvidenceProof` cover all evidence concepts
4. **Make product decisions** for the 8 fields requiring product decisions
5. **Trace `cited_url` and `cited_passage` producers** to confirm they are duplicates of `CitationEvidence` fields
6. **Redefine `evidenceBackedReportFormatter.ts`** as a projection layer that consumes existing types

**Do not automatically recommend implementation.** The existing evidence model is already canonical. The proposed `CanonicalEvidenceRecord` should be eliminated, not extended.

---

## Final Quality Statement

This phase has established:

1. **The repository's production architecture is already canonical** with clear separation between persistence authority, domain representations, and score authority.

2. **The proposed `CanonicalEvidenceRecord` is NOT needed** as a new domain entity. It would duplicate existing types.

3. **8 fields are immediately implementable** by reusing existing types and persistence.

4. **2 fields require producer tracing** to confirm they are duplicates.

5. **1 field is blocked** pending scoring engine modification.

6. **8 fields require product decisions** before implementation.

7. **The build architecture has a real defect** that should be fixed independently.

**No implementation changes are authorized.** The next phase should focus on:

1. Fixing the build architecture
2. Eliminating the proposed canonical contract
3. Reusing existing types
4. Making product decisions for blocked fields
