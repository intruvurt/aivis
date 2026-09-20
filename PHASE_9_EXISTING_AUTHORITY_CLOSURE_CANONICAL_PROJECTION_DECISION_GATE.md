# Phase 9 — Existing Authority Closure & Canonical Projection Decision Gate

## Executive Finding

The repository has a **production-authoritative evidence domain** with clear separation between:

- **Persistence authority**: `citation_ledger` (migration 026) — explicitly declared "single immutable evidence source of truth"
- **Domain representations**: `RawEvidence`, `CitationEvidence`, `EntityEvidence`, `EvidenceProof` — typed projections
- **Score authority**: `ScoringResult` + `audit_score_snapshots` — persisted score metadata

The proposed `CanonicalEvidenceRecord` is **not needed** as a new domain entity. The existing architecture already provides all required semantics under different names. The correct architectural decision is to **reuse existing authority** rather than create a second model.

---

## Section 1 — Ledger Identity

### 1.1 `citation_ledger` Identity Fields

**File:** `server/db/migrations/026_unify_cite_ledger.sql`

| Field           | Type | Generation                                                 | Meaning                                            |
| --------------- | ---- | ---------------------------------------------------------- | -------------------------------------------------- |
| `id`            | UUID | `gen_random_uuid()`                                        | Database row identity                              |
| `evidence_hash` | TEXT | `encode(digest(raw_evidence, 'sha256'), 'hex')`            | Content identity (SHA-256 of raw_evidence)         |
| `ledger_hash`   | TEXT | `encode(digest(jsonb_build_object(...), 'sha256'), 'hex')` | Ledger row identity (SHA-256 of canonicalized row) |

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

| Field                           | What It Identifies                           | Stable?                    |
| ------------------------------- | -------------------------------------------- | -------------------------- |
| `citation_ledger.id`            | Database row                                 | ✅ Yes (UUID)              |
| `citation_ledger.evidence_hash` | Content (SHA-256 of raw_evidence)            | ✅ Yes (content-addressed) |
| `citation_ledger.ledger_hash`   | Ledger row (SHA-256 of canonicalized fields) | ✅ Yes (content-addressed) |

**Finding:** The repository has **three distinct identity concepts**:

1. **Row identity** (`id`) — identifies a ledger entry
2. **Content identity** (`evidence_hash`) — identifies the raw evidence content
3. **Ledger identity** (`ledger_hash`) — identifies the complete ledger row state

**The proposed `evidence_id` is UNRESOLVED** — it could map to any of these three, but the mapping is not established.

---

## Section 2 — Raw Evidence Hashing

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

## Section 3 — Citation Authority

### 3.1 `CitationEvidence` Producer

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

### 3.2 `citation_ledger` Citation Fields

**File:** `server/db/migrations/026_unify_cite_ledger.sql`

| Field          | Type                  | Meaning                      |
| -------------- | --------------------- | ---------------------------- |
| `cited`        | BOOLEAN               | Whether the entity was cited |
| `context`      | TEXT                  | Surrounding context          |
| `source_url`   | (via `sources` table) | Source URL                   |
| `raw_evidence` | TEXT                  | Raw evidence text            |

### 3.3 Citation Chain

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

### 3.4 Verdict

**`CitationEvidence` is LIKELY the authoritative citation representation**, pending producer/persistence proof. The fields `quoted_text` and `source_url` map to the proposed `cited_passage` and `cited_url`.

**The proposed `cited_url` and `cited_passage` are LIKELY DUPLICATES** of `CitationEvidence.source_url` and `CitationEvidence.quoted_text`, pending producer trace.

---

## Section 4 — Score Authority

### 4.1 Score Lineage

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

### 4.2 `audit_score_snapshots` Schema

**File:** `server/db/migrations/030_score_snapshots_canonical_cite_refs.sql`

| Column                 | Type    | Source                                     |
| ---------------------- | ------- | ------------------------------------------ |
| `audit_id`             | UUID    | FK to audits                               |
| `visibility_score`     | INTEGER | From `ScoringResult.overall_score`         |
| `blocker_count`        | INTEGER | From `contradictionReport?.blocker_count`  |
| `execution_class`      | TEXT    | From `analysis_integrity.execution_class`  |
| `information_gain`     | NUMERIC | From `geo_signal_profile.information_gain` |
| `contradiction_status` | TEXT    | From `contradiction_report.status`         |

### 4.3 Score Authority Verdict

| Field           | Persisted Authority                                                  | API Exposed? |
| --------------- | -------------------------------------------------------------------- | ------------ |
| `final_score`   | `audits.visibility_score` + `audit_score_snapshots.visibility_score` | ✅ Yes       |
| `blocker_count` | `audit_score_snapshots.blocker_count`                                | ✅ Yes       |
| `cap`           | `audits.result.score_cap` (JSONB)                                    | ✅ Yes       |
| `cap_reason`    | `audits.result.score_cap_reason` (JSONB)                             | ✅ Yes       |
| `raw_score`     | **NOT PERSISTED**                                                    | ❌ No        |

**Finding:** `final_score`, `blocker_count`, `cap`, and `cap_reason` are **persisted and exposed**. `raw_score` is **NOT persisted** and **NOT exposed**.

### 4.4 `blocker_count` Provenance

**File:** `server/src/services/auditPersistenceService.ts:155`

```typescript
Number(contradictionReport?.blocker_count || 0),
```

**Finding:** `audit_score_snapshots.blocker_count` is populated from `contradictionReport?.blocker_count`, NOT from `hard_blockers.length`. These may be different values.

**The chain `hard_blockers → blocker_count → audit_score_snapshots.blocker_count` is NOT proven.**

---

## Section 5 — Evidence Authority

### 5.1 Evidence Object Classification

| Object             | Role                                        | Authority       |
| ------------------ | ------------------------------------------- | --------------- |
| `RawEvidence`      | Domain representation                       | TypeScript type |
| `ScoredEvidence`   | Domain representation (extends RawEvidence) | TypeScript type |
| `Evidence`         | Legacy alias (extends RawEvidence)          | TypeScript type |
| `CitationEvidence` | Domain representation (citation-specific)   | TypeScript type |
| `EntityEvidence`   | Domain representation (entity-specific)     | TypeScript type |
| `EvidenceProof`    | Backend service projection                  | Service type    |
| `SSFREvidenceItem` | Scoring engine input                        | TypeScript type |
| `citation_ledger`  | **Persistence authority**                   | Database table  |
| `audit_evidence`   | Persistence (secondary)                     | Database table  |

### 5.2 Authority Hierarchy

```
citation_ledger (PERSISTENCE AUTHORITY)
    ↓
EvidenceProof (SERVICE PROJECTION)
    ↓
API
    ↓
Frontend evidenceList
```

### 5.3 Verdict

**The persistence authority is `citation_ledger`.** The TypeScript types (`RawEvidence`, `CitationEvidence`, etc.) are **domain representations** that may or may not map directly to `citation_ledger` columns.

**The proposed `CanonicalEvidenceRecord` would be a THIRD layer** — neither persistence authority nor domain representation.

---

## Section 6 — Canonical Projection Necessity

### 6.1 Architecture Options

| Option                                 | Description                                | Evidence Support           |
| -------------------------------------- | ------------------------------------------ | -------------------------- |
| **A. Unnecessary duplicate**           | Existing model already covers all needs    | ✅ Supported               |
| **B. Valid API/read-model projection** | New type for API consumption only          | ⚠️ Possible but not proven |
| **C. Valid audit-result aggregate**    | New type for audit result composition      | ⚠️ Possible but not proven |
| **D. Valid new domain entity**         | New domain concept not covered by existing | ❌ Not supported           |
| **E. Unresolved**                      | Insufficient evidence                      | ⚠️ Possible                |

### 6.2 Decision

**Option A is supported by repository evidence.** The existing evidence model (`citation_ledger` + `RawEvidence` + `CitationEvidence` + `EvidenceProof`) already covers all evidence concepts. The proposed `CanonicalEvidenceRecord` would be a **second model** that duplicates existing fields.

### 6.3 Recommendation

**Do not create `CanonicalEvidenceRecord` as a new domain entity.** Instead:

1. **Reuse `citation_ledger`** as the persistence authority
2. **Reuse `EvidenceProof`** as the service projection
3. **Reuse `RawEvidence` / `CitationEvidence`** as domain representations
4. **If a read-model is needed**, create it as a projection from existing types, not as a new domain entity

---

## Section 7 — Corrections to Phase 8

### 7.1 Phase 8 Corrections

| Phase 8 Conclusion                                                               | Correction                                                                                                                                                                                |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "RawEvidence, CitationEvidence, EntityEvidence, EvidenceProof are all canonical" | **Too broad.** Only `citation_ledger` is explicitly declared canonical. The TypeScript types are domain representations, not necessarily canonical.                                       |
| "`cited_url` and `cited_passage` are DUPLICATES"                                 | **Likely correct**, but pending producer trace. Should be classified as "LIKELY DUPLICATE, pending proof."                                                                                |
| "`evidence_id` is DUPLICATE of citation_ledger.id / evidence_hash"               | **Incorrect.** These are three different identity concepts. `evidence_id` remains UNRESOLVED.                                                                                             |
| "`raw_response_hash` is DUPLICATE of evidence_hash"                              | **Incorrect.** `raw_evidence` is not proven to be the raw provider response. `raw_response_hash` remains UNRESOLVED.                                                                      |
| "`blocker_count` is DERIVABLE from hard_blockers.length"                         | **Partially correct.** `audit_score_snapshots.blocker_count` exists but is populated from `contradictionReport?.blocker_count`, not from `hard_blockers.length`. The chain is NOT proven. |

### 7.2 Revised Classification

| Field                 | Phase 8 Classification  | Revised Classification                                                                                    |
| --------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------- |
| `provider_name`       | DUPLICATE               | **DUPLICATE** ✅                                                                                          |
| `provider`            | ESTABLISHED             | **ESTABLISHED** ✅                                                                                        |
| `transport`           | ESTABLISHED             | **ESTABLISHED** ✅                                                                                        |
| `model_id`            | ESTABLISHED             | **ESTABLISHED** ✅                                                                                        |
| `query`               | ESTABLISHED             | **ESTABLISHED** ✅                                                                                        |
| `timestamp`           | ESTABLISHED             | **ESTABLISHED** ✅                                                                                        |
| `failure_reason`      | NEW PRODUCT REQUIREMENT | **NEW PRODUCT REQUIREMENT** ✅                                                                            |
| `mentioned`           | OBSERVED VALUE          | **OBSERVED VALUE** ✅                                                                                     |
| `cited`               | OBSERVED VALUE          | **OBSERVED VALUE** ✅                                                                                     |
| `cited_url`           | DUPLICATE               | **LIKELY DUPLICATE, pending producer trace**                                                              |
| `cited_passage`       | DUPLICATE               | **LIKELY DUPLICATE, pending producer trace**                                                              |
| `confidence`          | CONFLICTING SEMANTICS   | **CONFLICTING SEMANTICS** ✅                                                                              |
| `final_score`         | ESTABLISHED             | **ESTABLISHED** ✅                                                                                        |
| `cap_reason`          | ESTABLISHED             | **ESTABLISHED** ✅                                                                                        |
| `raw_score`           | UNPROVEN                | **UNPROVEN** ✅                                                                                           |
| `capped`              | DERIVABLE               | **DERIVABLE** ✅                                                                                          |
| `blocker_count`       | DERIVABLE               | **DERIVABLE from hard_blockers.length, but audit_score_snapshots.blocker_count has different provenance** |
| `status`              | NEW PRODUCT REQUIREMENT | **NEW PRODUCT REQUIREMENT** ✅                                                                            |
| `evidence_id`         | DUPLICATE               | **UNRESOLVED** (three different identity concepts exist)                                                  |
| `raw_response_hash`   | DUPLICATE               | **UNRESOLVED** (raw_evidence provenance not proven)                                                       |
| `claim_support`       | NEW PRODUCT REQUIREMENT | **NEW PRODUCT REQUIREMENT** ✅                                                                            |
| `provider_coverage.*` | NEW PRODUCT REQUIREMENT | **NEW PRODUCT REQUIREMENT** ✅                                                                            |
| `public_report_gates` | SEPARATE CONCERN        | **SEPARATE CONCERN** ✅                                                                                   |

---

## Section 8 — Implementation Gate (Revised)

### GREEN — Proven and safe to implement

| Field           | Source                           | Evidence                                                                       |
| --------------- | -------------------------------- | ------------------------------------------------------------------------------ |
| `provider`      | `ProbeAIResult.engine`           | `existenceProbe.ts:35-50`                                                      |
| `transport`     | `ProbeAIResult.via`              | `existenceProbe.ts:35-50`                                                      |
| `model_id`      | `ProbeAIResult.model`            | `existenceProbe.ts:35-50`                                                      |
| `query`         | `ProbeResult.query`              | `existenceProbe.ts`                                                            |
| `timestamp`     | `ProbeResult.probed_at`          | `existenceProbe.ts`                                                            |
| `final_score`   | `ScoringResult.overall_score`    | `scoringEngine.ts:382`                                                         |
| `cap_reason`    | `ScoringResult.score_cap_reason` | `scoringEngine.ts:384`                                                         |
| `capped`        | `score_cap !== null`             | DERIVABLE                                                                      |
| `blocker_count` | `hard_blockers.length`           | DERIVABLE (but `audit_score_snapshots.blocker_count` has different provenance) |
| `mentioned`     | `ProbeAIResult.mentioned`        | OBSERVED VALUE                                                                 |
| `cited`         | `ProbeAIResult.cited`            | OBSERVED VALUE                                                                 |

### YELLOW — Requires explicit decision

| Field                 | Reason                                                                     |
| --------------------- | -------------------------------------------------------------------------- |
| `raw_score`           | Requires modifying `scoringEngine.ts` to expose `uncapped_score`           |
| `confidence`          | Six different producers — requires decision on which to canonicalize       |
| `failure_reason`      | Requires defining failure vocabulary distinct from `absenceReason`         |
| `status`              | Requires defining probe execution status vocabulary                        |
| `claim_support`       | Requires defining claim concept                                            |
| `provider_coverage.*` | Requires defining coverage meaning                                         |
| `cited_url`           | LIKELY DUPLICATE of `CitationEvidence.source_url`, pending producer trace  |
| `cited_passage`       | LIKELY DUPLICATE of `CitationEvidence.quoted_text`, pending producer trace |

### RED — Do not implement

| Field                 | Reason                                               |
| --------------------- | ---------------------------------------------------- |
| `provider_name`       | DUPLICATE of `provider`                              |
| `evidence_id`         | UNRESOLVED — three different identity concepts exist |
| `raw_response_hash`   | UNRESOLVED — `raw_evidence` provenance not proven    |
| `public_report_gates` | SEPARATE CONCERN — not canonical evidence            |

---

## Section 9 — Canonical Projection Decision

### 9.1 The Fundamental Question

> **Does AiVIS need a new canonical contract, or does it already have canonical persistence + domain objects and only need a read-model/report projection?**

### 9.2 Answer

**AiVIS already has canonical persistence + domain objects.** The proposed `CanonicalEvidenceRecord` is **not needed** as a new domain entity.

### 9.3 Correct Architecture

```
Provider Probe
    ↓
CitationEvidence / EntityEvidence / RawEvidence (domain representations)
    ↓
citation_ledger (PERSISTENCE AUTHORITY)
    ↓
audit_score_snapshots (score authority)
    ↓
EvidenceProof (service projection)
    ↓
API
    ↓
Frontend evidenceList (UI projection)
    ↓
Public Report (presentation)
```

### 9.4 What Should Happen to the Proposed Contract

| Component                                              | Disposition                                          |
| ------------------------------------------------------ | ---------------------------------------------------- |
| `shared/canonicalEvidence.ts`                          | **ELIMINATE** — duplicates existing types            |
| `server/src/services/canonicalResultAssembler.ts`      | **ELIMINATE** — not needed                           |
| `server/src/services/evidenceBackedReportFormatter.ts` | **KEEP** — but as a presentation layer, not evidence |
| `server/src/tests/canonicalEvidenceContract.test.ts`   | **ELIMINATE** — tests a duplicate model              |

### 9.5 What Should Be Done Instead

1. **Fix the build architecture** — Ensure clean checkout reproducibility
2. **Reuse existing types** — `RawEvidence`, `CitationEvidence`, `EvidenceProof`
3. **Reuse existing persistence** — `citation_ledger`, `audit_score_snapshots`
4. **If a read-model is needed**, create it as a projection from existing types
5. **Make product decisions** for YELLOW fields before any implementation

---

## Section 10 — Recommended Next Phase

**Phase 10 — Build Architecture Fix & Existing Model Reuse Decision**

This phase should:

1. **Fix the build architecture** — Move `canonicalEvidence.ts` to `shared/src/` or modify build script
2. **Eliminate the proposed canonical contract** — Remove `canonicalEvidence.ts`, `canonicalResultAssembler.ts`, `canonicalEvidenceContract.test.ts`
3. **Reuse existing types** — Document how `RawEvidence`, `CitationEvidence`, `EvidenceProof` cover all evidence concepts
4. **Make product decisions** for YELLOW fields (`raw_score`, `confidence`, `failure_reason`, `status`, `claim_support`, `provider_coverage.*`)
5. **Trace `cited_url` and `cited_passage` producers** to confirm they are duplicates of `CitationEvidence` fields

**Do not automatically recommend implementation.** The existing evidence model is already canonical. The proposed `CanonicalEvidenceRecord` should be eliminated, not extended.

---

## Final Quality Statement

This phase has established:

1. **`citation_ledger` is the persistence authority** — explicitly declared "single immutable evidence source of truth"
2. **Three distinct identity concepts exist** — `id` (row), `evidence_hash` (content), `ledger_hash` (ledger row)
3. **`raw_evidence` provenance is not proven** — it may not be the raw provider response
4. **`CitationEvidence` is likely the authoritative citation representation** — pending producer trace
5. **Score authority is split** — `ScoringResult` (in-memory) + `audit_score_snapshots` (persisted)
6. **`blocker_count` has different provenance** in `hard_blockers` vs `audit_score_snapshots`
7. **The proposed `CanonicalEvidenceRecord` is not needed** — existing types cover all concepts

**No implementation changes are authorized.** The next phase should focus on:

1. Eliminating the proposed canonical contract
2. Fixing the build architecture
3. Reusing existing types
4. Making product decisions for YELLOW fields
