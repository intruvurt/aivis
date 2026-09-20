# Phase 8 — Existing Domain Authority & Contract Reconciliation

## Executive Finding

The repository contains a **production-authoritative evidence domain** centered on `citation_ledger` (migration 026) and `audit_evidence` (migration 021). The proposed `CanonicalEvidenceRecord` would introduce a **second evidence model** that duplicates, conflates, or invents semantics already established by these existing objects. Only **4 of 22 proposed canonical fields** are immediately implementable without product/methodology decisions. The remaining 18 fields are either UNPROVEN, DUPLICATE, or require NEW PRODUCT REQUIREMENTS.

---

## Section A — Existing Evidence Domain

### A.1 Type Definitions

| Type               | File                                          | Line            | Definition                                                                                                                         |
| ------------------ | --------------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `RawEvidence`      | `shared/types/evidence.ts`                    | 140-152         | `id`, `audit_id`, `type`, `domain`, `polarity`, `context`, `source`, `content`, `metadata`, `provenance`, `extracted_at`           |
| `ScoredEvidence`   | `shared/types/evidence.ts`                    | 155-160         | Extends `RawEvidence` with `confidence?`, `impact_score?`, `category?`                                                             |
| `Evidence`         | `shared/types/evidence.ts`                    | 166-168         | Extends `RawEvidence` with `relevance_score?` (legacy alias)                                                                       |
| `CitationEvidence` | `shared/types/evidence.ts`                    | 175-186         | `quoted_text`, `source_url`, `surrounding_context`, `citation_type`, `confidence`, `ai_surface?`                                   |
| `EntityEvidence`   | `shared/types/evidence.ts`                    | 193-203         | `name`, `entity_type`, `canonical_id?`, `mentions`, `contexts`, `confidence`                                                       |
| `EvidenceProof`    | `server/src/services/auditEvidenceService.ts` | 14-24           | `evidence_id`, `rule`, `selector`, `raw_evidence`, `confidence`, `extracted_at`, `brag_id`, `remediation_id`, `remediation_status` |
| `SSFREvidenceItem` | `shared/types/evidence.ts`                    | (scoring input) | `evidence_key`, `status`, `confidence`, `value?`, `measured_at?`                                                                   |

### A.2 Relationship Map

```
RawEvidence (base)
    ↓ extends
ScoredEvidence (adds confidence, impact_score)
    ↓ extends
Evidence (adds relevance_score, legacy alias)

CitationEvidence (independent — structured for AI surface attribution)
EntityEvidence (independent — structured for KG disambiguation)
EvidenceProof (independent — backend service projection)

SSFREvidenceItem (independent — scoring engine input)
```

**Finding:** `RawEvidence`, `ScoredEvidence`, and `Evidence` form an inheritance chain. `CitationEvidence`, `EntityEvidence`, `EvidenceProof`, and `SSFREvidenceItem` are **independent types** serving different purposes.

### A.3 Construction Sites

| Type               | Construction Sites                                                       |
| ------------------ | ------------------------------------------------------------------------ |
| `RawEvidence`      | `server/src/evidenceUtils.ts:50,71,98,162`                               |
| `ScoredEvidence`   | Scoring pipeline (downstream of `RawEvidence`)                           |
| `CitationEvidence` | `server/src/services/citeLedgerPipeline.ts:24-25`                        |
| `EntityEvidence`   | `server/src/controllers/entity.controllers.ts:36,50,1069,1224,1270,1586` |
| `EvidenceProof`    | `server/src/services/auditEvidenceService.ts:71,78`                      |
| `SSFREvidenceItem` | `server/src/services/scoringEngine.ts` (input)                           |

### A.4 Persistence

| Type                             | Table                                                  | Migration                             |
| -------------------------------- | ------------------------------------------------------ | ------------------------------------- |
| `RawEvidence` / `ScoredEvidence` | `audit_evidence`                                       | `021_agentic_compliance_pipeline.sql` |
| `CitationEvidence`               | `citation_ledger`                                      | `026_unify_cite_ledger.sql`           |
| `EntityEvidence`                 | (entity tables)                                        | Various                               |
| `EvidenceProof`                  | (projection from `audit_evidence` + `citation_ledger`) | N/A                                   |
| `SSFREvidenceItem`               | (in-memory only, input to scoring)                     | N/A                                   |

### A.5 `citation_ledger` Schema (Migration 026)

```sql
CREATE TABLE citation_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_id UUID NOT NULL REFERENCES scan_runs(id),
  query_id UUID NOT NULL REFERENCES scan_queries(id),
  source_id UUID NOT NULL REFERENCES sources(id),
  source_type TEXT CHECK (source_type IN ('web','pdf','api','social','news')),
  position INTEGER NOT NULL,
  mentioned BOOLEAN NOT NULL DEFAULT false,
  cited BOOLEAN NOT NULL DEFAULT false,
  context TEXT,
  sentiment TEXT CHECK (sentiment IN ('positive','neutral','negative')),
  confidence NUMERIC(4,3) CHECK (confidence BETWEEN 0 AND 1),
  model TEXT NOT NULL,
  raw_evidence TEXT NOT NULL,
  extracted_signal JSONB NOT NULL DEFAULT '{}',
  evidence_hash TEXT NOT NULL,
  ledger_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

**Finding:** `citation_ledger` is the **canonical immutable evidence source of truth** (per migration 026 comment). It has:

- `mentioned` boolean
- `cited` boolean
- `confidence` (NUMERIC(4,3), 0-1)
- `model` (TEXT)
- `raw_evidence` (TEXT)
- `evidence_hash` (TEXT)
- `ledger_hash` (TEXT)
- `created_at` (TIMESTAMPTZ)

### A.6 `audit_evidence` Schema (Migration 021)

```sql
CREATE TABLE citation_hit_checks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id UUID NOT NULL,
  post_id UUID NOT NULL,
  scan_id UUID,
  model_provider TEXT NOT NULL,
  query TEXT NOT NULL,
  cited BOOLEAN NOT NULL,
  citation_url TEXT,
  confidence NUMERIC(5,2) NOT NULL DEFAULT 0,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  evidence_hash TEXT NOT NULL,
  check_payload JSONB NOT NULL DEFAULT '{}'
);
```

**Finding:** `citation_hit_checks` (part of `audit_evidence` family) has:

- `cited` boolean
- `citation_url` TEXT
- `confidence` NUMERIC(5,2)
- `evidence_hash` TEXT
- `model_provider` TEXT

---

## Section B — Evidence Object Relationship Map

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
└─────────────────────────────────────────────────────────────────┘
```

**Finding:** The existing evidence domain is **already canonical**. The proposed `CanonicalEvidenceRecord` would be a **second model** that overlaps with `RawEvidence`, `CitationEvidence`, and `EvidenceProof`.

---

## Section C — Identity Forensics

### C.1 Identity Fields

| Field                           | Object             | Generated By                                                            | Stable?                    | Persisted?             | Exposed to Frontend?   |
| ------------------------------- | ------------------ | ----------------------------------------------------------------------- | -------------------------- | ---------------------- | ---------------------- |
| `RawEvidence.id`                | `RawEvidence`      | Caller (string)                                                         | Depends on caller          | ✅ `audit_evidence.id` | ✅ `evidenceList[].id` |
| `CitationEvidence` (no id)      | `CitationEvidence` | N/A                                                                     | N/A                        | N/A                    | N/A                    |
| `citation_ledger.id`            | DB row             | `gen_random_uuid()`                                                     | ✅ Yes                     | ✅ Yes                 | ✅ Yes                 |
| `citation_ledger.evidence_hash` | Content hash       | `encode(digest(raw_evidence, 'sha256'), 'hex')`                         | ✅ Yes (content-addressed) | ✅ Yes                 | ✅ Yes                 |
| `citation_ledger.ledger_hash`   | Ledger hash        | `encode(digest(jsonb_build_object(...), 'sha256'), 'hex')`              | ✅ Yes (content-addressed) | ✅ Yes                 | ❌ No                  |
| `EvidenceProof.evidence_id`     | Projection         | Maps to `audit_evidence.evidence_id` or `citation_ledger.evidence_hash` | Depends on source          | N/A (projection)       | ✅ Yes                 |
| `EvidenceProof.extracted_at`    | Timestamp          | `audit_evidence.created_at` or `citation_ledger.created_at`             | ✅ Yes                     | ✅ Yes                 | ✅ Yes                 |

### C.2 Frontend Evidence Fields

**File:** `client/src/pages/AuditReport.tsx`

```typescript
evidenceList?: Array<{
  id: string;           // Maps to EvidenceProof.evidence_id
  type: string;         // Maps to EvidenceType
  confidence?: number | string;
  source_url?: string;  // Maps to citation_ledger.source_url or ProbeWebResult.url
  source_kind?: string;
  hash?: string;        // Maps to citation_ledger.evidence_hash
  observed_at?: string; // Maps to EvidenceProof.extracted_at
  notes?: string;
}>;
```

**Finding:** The frontend already has `id`, `hash`, and `observed_at` as **separate fields**. These map to:

- `id` → `EvidenceProof.evidence_id` → `audit_evidence.evidence_id` or `citation_ledger.evidence_hash`
- `hash` → `citation_ledger.evidence_hash` (content-addressed SHA-256)
- `observed_at` → `EvidenceProof.extracted_at` → `created_at`

### C.3 Identity Verdict

**The repository already has stable identity for evidence:**

- Database identity: `citation_ledger.id` (UUID)
- Content identity: `citation_ledger.evidence_hash` (SHA-256 of raw_evidence)
- Observation timestamp: `citation_ledger.created_at`

**The proposed `evidence_id` and `raw_response_hash` fields are DUPLICATES of existing identity fields.**

---

## Section D — Scoring Provenance

### D.1 Score Lineage

```
SSFREvidenceItem[]
    ↓
buildEvidenceMap() — deduplicates by evidence_key
    ↓
computeCategoryScore() — per-category confidence-weighted mean
    ↓
weightedCore = Σ(category.score × category.weight)
    ↓
uncappedScore = clamp(weightedCore, 0, 100)  ← LOCAL VARIABLE
    ↓
blockerCount = count of hard blockers
    ↓
cap = blockerCount >= 3 ? 59 : blockerCount >= 1 ? 79 : null
    ↓
overallScore = cap !== null ? Math.min(cap, uncappedScore) : uncappedScore
    ↓
return {
  overall_score: overallScore,        ← CROSSES BOUNDARY
  score_cap: cap,                     ← CROSSES BOUNDARY
  score_cap_reason: string | null,    ← CROSSES BOUNDARY
  hard_blockers: string[],            ← CROSSES BOUNDARY
  ...
}
```

### D.2 What Crosses the Function Boundary

| Field              | In Return? | Crosses Boundary?               |
| ------------------ | ---------- | ------------------------------- |
| `overall_score`    | ✅ Yes     | ✅ Yes                          |
| `score_cap`        | ✅ Yes     | ✅ Yes                          |
| `score_cap_reason` | ✅ Yes     | ✅ Yes                          |
| `hard_blockers`    | ✅ Yes     | ✅ Yes                          |
| `uncappedScore`    | ❌ No      | ❌ **NO** — local variable only |

### D.3 `raw_score` Verdict

**`raw_score` is UNPROVEN.** `uncappedScore` is a local variable in `scoringEngine.ts:319`. It does NOT cross the function boundary. To make `raw_score` available, the scoring engine must be modified to include `uncapped_score` in the return value.

### D.4 `capped` Verdict

**`capped` is DERIVABLE.** `capped = score_cap !== null` can be computed from the existing return value.

### D.5 `blocker_count` Verdict

**`blocker_count` is DERIVABLE.** `blocker_count = hard_blockers.length` can be computed from the existing return value.

**Additionally:** `audit_score_snapshots` table has a `blocker_count` column (migration 030). This is **persisted** and **exposed via API**.

### D.6 `cap_reason` Verdict

**`cap_reason` is ESTABLISHED.** `score_cap_reason` is returned by the scoring engine. The canonical field can map directly.

### D.7 `final_score` Verdict

**`final_score` is ESTABLISHED.** `overall_score` is returned by the scoring engine. The canonical field can map directly.

---

## Section E — Provider / Transport / Model

### E.1 Existing Fields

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

### E.2 Canonical Contract Claims

| Canonical Field | Claimed Source         | Issue                                   |
| --------------- | ---------------------- | --------------------------------------- |
| `provider_name` | `ProbeAIResult.engine` | **DUPLICATE** — same as `provider`      |
| `provider`      | `ProbeAIResult.engine` | **DUPLICATE** — same as `provider_name` |
| `transport`     | `ProbeAIResult.via`    | ✅ Distinct                             |
| `model_id`      | `ProbeAIResult.model`  | ✅ Distinct                             |

### E.3 Verdict

**`provider_name` and `provider` are DUPLICATE.** Both map to `ProbeAIResult.engine`. The canonical contract should have **one provider identity field**.

**`transport` is ESTABLISHED** — maps to `ProbeAIResult.via`.

**`model_id` is ESTABLISHED** — maps to `ProbeAIResult.model` or `citation_ledger.model`.

---

## Section F — Mention Semantics

### F.1 `mentioned` Producer

**File:** `server/src/services/existenceProbe.ts`

For AI probes:

1. Raw response is sent to analysis prompt (`google/gemini-2.5-flash-lite`)
2. Analysis returns JSON with `mentioned: boolean`
3. If analysis fails, `heuristicFromRaw()` checks if brand name appears in response

For web probes:

1. `checkWebSearchPresence()` returns `presence.found`
2. `webResultFromPresence()` maps to `mentioned: presence.found`

### F.2 `mentioned` Consumers

| Consumer                    | File                                           | Usage                                  |
| --------------------------- | ---------------------------------------------- | -------------------------------------- |
| `answerPresenceService.ts`  | `server/src/services/answerPresenceService.ts` | Aggregates into `model_presence_score` |
| `citation_ledger.mentioned` | DB                                             | Persisted                              |
| `citation_hit_checks.cited` | DB                                             | Related but different field            |

### F.3 Verdict

**`mentioned` is an OBSERVED VALUE** with a defined producer (analysis prompt or heuristic). Its semantics are **implementation-defined**, not normatively defined. The canonical contract can preserve the boolean but should not promote it to a methodology claim.

---

## Section G — Citation Semantics

### G.1 Citation Chain

```
Provider Response (rawResponse)
    ↓
Analysis Prompt (google/gemini-2.5-flash-lite)
    ↓
JSON: { mentioned, cited, position, excerpt, ... }
    ↓
ProbeAIResult { cited, excerpt, ... }
    ↓
citation_ledger { cited, context, raw_evidence, ... }
```

### G.2 `cited` Producer

**File:** `server/src/services/existenceProbe.ts`

For AI probes:

- Analysis prompt returns `cited: boolean`
- `cited` means "the AI response cited the brand with a URL"

For web probes:

- `cited = mentioned && position !== null && position <= 3`

### G.3 `cited_url` and `cited_passage` Provenance

| Canonical Field | Claimed Source          | Actual Provenance                                                          |
| --------------- | ----------------------- | -------------------------------------------------------------------------- |
| `cited_url`     | `ProbeWebResult.url`    | `ProbeWebResult.url` is the **web search result URL**, not the cited URL   |
| `cited_passage` | `ProbeAIResult.excerpt` | `ProbeAIResult.excerpt` is an **extraction window**, not the cited passage |

### G.4 `CitationEvidence` Already Exists

**File:** `shared/types/evidence.ts:175-186`

```typescript
export interface CitationEvidence {
  quoted_text: string; // ← This is the cited passage
  source_url: string; // ← This is the cited URL
  surrounding_context: string;
  citation_type:
    "fact" | "definition" | "comparison" | "statistics" | "expertise";
  confidence: number;
  ai_surface?: "chatgpt" | "claude" | "perplexity" | "google_ai_mode";
}
```

**Finding:** `CitationEvidence` already represents the required citation semantics with `quoted_text` and `source_url`. The proposed `cited_url` and `cited_passage` fields are **DUPLICATES** of `CitationEvidence.source_url` and `CitationEvidence.quoted_text`.

### G.5 Verdict

**`cited_url` and `cited_passage` are DUPLICATES** of `CitationEvidence.source_url` and `CitationEvidence.quoted_text`.

---

## Section H — Confidence Forensics

### H.1 Confidence Producers

| Producer                         | File                | Algorithm                    | Range | Meaning                               |
| -------------------------------- | ------------------- | ---------------------------- | ----- | ------------------------------------- |
| `ProbeAIResult.confidence`       | `existenceProbe.ts` | Analysis prompt or heuristic | 0-1   | Mention/citation detection confidence |
| `SSFREvidenceItem.confidence`    | `scoringEngine.ts`  | Caller-provided              | 0-1   | Evidence extraction confidence        |
| `CitationEvidence.confidence`    | `evidence.ts`       | Citation extraction          | 0-1   | Citation confidence                   |
| `EntityEvidence.confidence`      | `evidence.ts`       | Entity resolution            | 0-1   | Entity resolution confidence          |
| `citation_ledger.confidence`     | DB                  | NUMERIC(4,3)                 | 0-1   | Persisted citation confidence         |
| `citation_hit_checks.confidence` | DB                  | NUMERIC(5,2)                 | 0-100 | Persisted hit confidence              |

### H.2 Verdict

**There is NO single canonical confidence concept.** The repository has **six different confidence producers** with different meanings and ranges. The canonical contract's single `confidence` field would **conflate** these.

**`confidence` is UNPROVEN** as a single canonical field.

---

## Section I — Failure / Absence / Status Semantics

### I.1 Existing Fields

| Field                            | Type                                                                     | Source                                | Meaning                    |
| -------------------------------- | ------------------------------------------------------------------------ | ------------------------------------- | -------------------------- |
| `SSFREvidenceStatus`             | `'present' \| 'partial' \| 'missing' \| 'invalid'`                       | `scoringEngine.ts`                    | Evidence extraction status |
| `EvidenceProvenance.extractor`   | `'crawler' \| 'schema_parser' \| 'llm' \| 'embedding_model' \| 'manual'` | `evidence.ts`                         | Extractor type             |
| `CitationEvidence.citation_type` | `'fact' \| 'definition' \| 'comparison' \| 'statistics' \| 'expertise'`  | `evidence.ts`                         | Citation type              |
| `ProbeAIResult.absenceReason`    | `string?`                                                                | `existenceProbe.ts`                   | Why brand was not found    |
| `discovery_threads.status`       | `'queued' \| 'drafted' \| 'approved' \| 'rejected' \| 'posted'`          | `021_agentic_compliance_pipeline.sql` | Thread status              |
| `agent_posts.status`             | `'published' \| 'deleted' \| 'failed'`                                   | `021_agentic_compliance_pipeline.sql` | Post status                |
| `evidence_drafts.review_state`   | `'pending' \| 'approved' \| 'rejected'`                                  | `021_agentic_compliance_pipeline.sql` | Review state               |

### I.2 `absenceReason` Values

From `existenceProbe.ts`:

- "Brand not mentioned in response (heuristic fallback)"
- "AI probe failed, no response from model"
- "no response from engine"

**Finding:** `absenceReason` describes **why the brand was not found**, not **why the probe failed**. These are different domains.

### I.3 `rawResponse.length > 0` Semantic Test

**Question:** Does `rawResponse.length > 0` have any legitimate semantic relationship to execution success/status?

**Answer:** **NO.** An empty response could mean:

- Provider returned empty string
- Provider returned whitespace only
- Provider returned error message
- Provider timed out
- Provider was unavailable

A non-empty response could mean:

- Provider returned valid answer
- Provider returned error message in body
- Provider returned unrelated content

**`rawResponse.length > 0` is NOT a valid status derivation.**

### I.4 Verdict

**`status` is NOT ESTABLISHED.** The repository has no probe execution status model. The proposed `status: 'success' \| 'failed' \| 'not_checked' \| 'timeout'` is a **NEW PRODUCT REQUIREMENT**.

**`failure_reason` is UNPROVEN.** `absenceReason` describes absence, not failure.

---

## Section J — Database Authority

### J.1 Evidence Tables

| Table                   | Migration                                     | Purpose                                          |
| ----------------------- | --------------------------------------------- | ------------------------------------------------ |
| `citation_ledger`       | `026_unify_cite_ledger.sql`                   | **Canonical immutable evidence source of truth** |
| `audit_evidence`        | `021_agentic_compliance_pipeline.sql`         | Primary evidence store                           |
| `citation_hit_checks`   | `021_agentic_compliance_pipeline.sql`         | Citation hit verification                        |
| `audit_score_snapshots` | `030_score_snapshots_canonical_cite_refs.sql` | Score snapshots with `blocker_count`             |
| `evidence_drafts`       | `021_agentic_compliance_pipeline.sql`         | Evidence drafts                                  |

### J.2 Column-to-Concept Mapping

| Concept           | Table.Column                                                           |
| ----------------- | ---------------------------------------------------------------------- |
| Evidence identity | `citation_ledger.id` (UUID), `citation_ledger.evidence_hash` (SHA-256) |
| Mention           | `citation_ledger.mentioned` (BOOLEAN)                                  |
| Citation          | `citation_ledger.cited` (BOOLEAN)                                      |
| Confidence        | `citation_ledger.confidence` (NUMERIC(4,3))                            |
| Model             | `citation_ledger.model` (TEXT)                                         |
| Raw evidence      | `citation_ledger.raw_evidence` (TEXT)                                  |
| Content hash      | `citation_ledger.evidence_hash` (TEXT)                                 |
| Ledger hash       | `citation_ledger.ledger_hash` (TEXT)                                   |
| Timestamp         | `citation_ledger.created_at` (TIMESTAMPTZ)                             |
| Blocker count     | `audit_score_snapshots.blocker_count` (INTEGER)                        |
| Score cap         | `audits.result.score_cap` (JSONB)                                      |
| Score cap reason  | `audits.result.score_cap_reason` (JSONB)                               |

### J.3 Verdict

**The database already contains fields corresponding to most proposed canonical fields.** The proposed `CanonicalEvidenceRecord` would duplicate existing database columns.

---

## Section K — API Authority

### K.1 Backend API Path

```
scoringEngine.ts → ScoringResult
    ↓
auditPersistenceService.ts → audits.result (JSONB)
    ↓
auditController.ts → getAuditById()
    ↓
auditFormatter.ts → AuditApiResponse
    ↓
HTTP response
    ↓
client/src/services/auditService.ts → audit object
    ↓
client/src/pages/AuditReport.tsx → evidenceList
```

### K.2 Frontend Evidence Fields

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

### K.3 Verdict

**The frontend already receives evidence fields.** The proposed canonical contract would add fields that are either DUPLICATES or NEW SEMANTICS.

---

## Section L — Proposed Canonical Contract Reconciliation

### L.1 Field-by-Field Classification

| Proposed Field        | Existing Authority                                              | Classification                     | Implementation Allowed?    |
| --------------------- | --------------------------------------------------------------- | ---------------------------------- | -------------------------- |
| `provider_name`       | `ProbeAIResult.engine`                                          | **DUPLICATE** (same as `provider`) | **NO**                     |
| `provider`            | `ProbeAIResult.engine`                                          | **ESTABLISHED**                    | **YES**                    |
| `transport`           | `ProbeAIResult.via`                                             | **ESTABLISHED**                    | **YES**                    |
| `model_id`            | `ProbeAIResult.model`                                           | **ESTABLISHED**                    | **YES**                    |
| `query`               | `ProbeResult.query`                                             | **ESTABLISHED**                    | **YES**                    |
| `timestamp`           | `ProbeResult.probed_at`                                         | **ESTABLISHED**                    | **YES**                    |
| `failure_reason`      | None                                                            | **NEW PRODUCT REQUIREMENT**        | **BLOCKED**                |
| `mentioned`           | `ProbeAIResult.mentioned`                                       | **OBSERVED VALUE**                 | **YES** (preserve boolean) |
| `cited`               | `ProbeAIResult.cited`                                           | **OBSERVED VALUE**                 | **YES** (preserve boolean) |
| `cited_url`           | `CitationEvidence.source_url`                                   | **DUPLICATE**                      | **NO**                     |
| `cited_passage`       | `CitationEvidence.quoted_text`                                  | **DUPLICATE**                      | **NO**                     |
| `confidence`          | Six different producers                                         | **CONFLICTING SEMANTICS**          | **BLOCKED**                |
| `final_score`         | `ScoringResult.overall_score`                                   | **ESTABLISHED**                    | **YES**                    |
| `cap_reason`          | `ScoringResult.score_cap_reason`                                | **ESTABLISHED**                    | **YES**                    |
| `raw_score`           | `uncappedScore` (local var)                                     | **UNPROVEN**                       | **BLOCKED**                |
| `capped`              | `score_cap !== null`                                            | **DERIVABLE**                      | **YES**                    |
| `blocker_count`       | `hard_blockers.length` or `audit_score_snapshots.blocker_count` | **DERIVABLE**                      | **YES**                    |
| `status`              | None                                                            | **NEW PRODUCT REQUIREMENT**        | **BLOCKED**                |
| `evidence_id`         | `citation_ledger.id` or `citation_ledger.evidence_hash`         | **DUPLICATE**                      | **NO**                     |
| `raw_response_hash`   | `citation_ledger.evidence_hash`                                 | **DUPLICATE**                      | **NO**                     |
| `claim_support`       | None                                                            | **NEW PRODUCT REQUIREMENT**        | **BLOCKED**                |
| `provider_coverage.*` | None                                                            | **NEW PRODUCT REQUIREMENT**        | **BLOCKED**                |
| `public_report_gates` | None                                                            | **SEPARATE CONCERN**               | **BLOCKED**                |

### L.2 Summary

| Classification                        | Count | Fields                                                                                                       |
| ------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------ |
| **ESTABLISHED** (YES)                 | 8     | `provider`, `transport`, `model_id`, `query`, `timestamp`, `final_score`, `cap_reason`, `mentioned`, `cited` |
| **DERIVABLE** (YES)                   | 2     | `capped`, `blocker_count`                                                                                    |
| **DUPLICATE** (NO)                    | 5     | `provider_name`, `cited_url`, `cited_passage`, `evidence_id`, `raw_response_hash`                            |
| **UNPROVEN** (BLOCKED)                | 1     | `raw_score`                                                                                                  |
| **NEW PRODUCT REQUIREMENT** (BLOCKED) | 5     | `failure_reason`, `status`, `claim_support`, `provider_coverage.*`, `public_report_gates`                    |
| **CONFLICTING SEMANTICS** (BLOCKED)   | 1     | `confidence`                                                                                                 |

**Total immediately implementable: 10 fields.**
**Total blocked: 7 fields.**
**Total duplicates (should be eliminated): 5 fields.**

---

## Section M — Canonical Model Decision

### M.1 Evidence Supporting Each Option

| Option                                     | Evidence                                                                                                                                                                |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Option 1: Existing model is sufficient** | `citation_ledger` is the canonical immutable evidence source of truth (migration 026). `RawEvidence`, `CitationEvidence`, `EntityEvidence` cover all evidence concepts. |
| **Option 2: Extend existing model**        | Some proposed fields (`status`, `failure_reason`, `claim_support`) are NEW PRODUCT REQUIREMENTS that could be added to existing types.                                  |
| **Option 3: Separate projection**          | `EvidenceProof` already serves as a projection from `audit_evidence` + `citation_ledger`.                                                                               |
| **Option 4: Separate canonical model**     | No evidence supports this. The proposed `CanonicalEvidenceRecord` duplicates existing fields.                                                                           |

### M.2 Decision

**Option 1 is supported by repository evidence.** The existing evidence model (`RawEvidence`, `CitationEvidence`, `EntityEvidence`, `EvidenceProof`) is already canonical. The proposed `CanonicalEvidenceRecord` would be a **second model** that duplicates existing fields.

**Recommendation:** Reuse the existing evidence model. Do not create a second canonical model.

---

## Section N — Public Report Separation

### N.1 Current Architecture

```
Evidence → Scoring → Public Report (score-band copy)
```

### N.2 `public_report_gates` Classification

**`public_report_gates` is a SEPARATE CONCERN.** It belongs to:

- **Report projection** — how evidence is presented
- **Presentation policy** — what claims are allowed

It does NOT belong to:

- Evidence (it's not evidence)
- Audit result (it's not a result)
- Access control (it's not entitlement)

**Verdict:** `public_report_gates` should remain separate from the canonical evidence contract.

---

## Section O — Build Architecture

### O.1 Current State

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

### O.2 Build Script Behavior

The `shared/scripts/build.cjs` script:

1. Compiles `.ts` files in `shared/src/` to `.js`
2. Copies root-level `.js` files to `dist/`
3. Does NOT compile root-level `.ts` files

### O.3 Issue Classification

| Issue                                | Classification          |
| ------------------------------------ | ----------------------- |
| `canonicalEvidence.ts` at root level | **SOURCE PLACEMENT**    |
| Manual `tsc` compilation             | **BUILD INCLUSION**     |
| Manual `dist/index.js` patch         | **BUILD SCRIPT DEFECT** |

### O.4 Verdict

The build issue is a **real engineering defect** independent of the canonical contract. The fix should follow the existing shared-package build architecture.

---

## Section P — Phase 7A Internal Consistency Check

### P.1 Phase 7A Conclusions Verified

| Phase 7A Conclusion                           | Verified?             | Correction                                                                         |
| --------------------------------------------- | --------------------- | ---------------------------------------------------------------------------------- |
| "Only 4 fields are immediately implementable" | **PARTIALLY CORRECT** | Actually **10 fields** are immediately implementable (8 ESTABLISHED + 2 DERIVABLE) |
| `provider_name` / `provider` duplication      | ✅ Correct            | None                                                                               |
| `raw_score` UNPROVEN                          | ✅ Correct            | None                                                                               |
| `status` NOT ESTABLISHED                      | ✅ Correct            | None                                                                               |
| `failure_reason` UNPROVEN                     | ✅ Correct            | None                                                                               |
| `cited_url` UNPROVEN                          | ✅ Correct            | None — but `CitationEvidence.source_url` already exists                            |
| `cited_passage` UNPROVEN                      | ✅ Correct            | None — but `CitationEvidence.quoted_text` already exists                           |
| `confidence` UNPROVEN                         | ✅ Correct            | None                                                                               |
| Existing evidence model                       | ✅ Correct            | None                                                                               |
| `public_report_gates` separate concern        | ✅ Correct            | None                                                                               |

### P.2 Corrections to Phase 7A

1. **"Only 4 fields are immediately implementable"** is too conservative. The correct count is **10 fields**:
   - `provider`, `transport`, `model_id`, `query`, `timestamp`, `final_score`, `cap_reason`, `mentioned`, `cited` (ESTABLISHED)
   - `capped`, `blocker_count` (DERIVABLE)

2. **`cited_url` and `cited_passage` are not just UNPROVEN** — they are **DUPLICATES** of `CitationEvidence.source_url` and `CitationEvidence.quoted_text`.

3. **`evidence_id` and `raw_response_hash` are not just UNRESOLVED** — they are **DUPLICATES** of `citation_ledger.id` and `citation_ledger.evidence_hash`.

---

## Section 15 — Implementation Gate

### GREEN — Proven and safe to implement

| Field           | Source                                                          | Evidence                                                   |
| --------------- | --------------------------------------------------------------- | ---------------------------------------------------------- |
| `provider`      | `ProbeAIResult.engine`                                          | `existenceProbe.ts:35-50`                                  |
| `transport`     | `ProbeAIResult.via`                                             | `existenceProbe.ts:35-50`                                  |
| `model_id`      | `ProbeAIResult.model`                                           | `existenceProbe.ts:35-50`                                  |
| `query`         | `ProbeResult.query`                                             | `existenceProbe.ts`                                        |
| `timestamp`     | `ProbeResult.probed_at`                                         | `existenceProbe.ts`                                        |
| `final_score`   | `ScoringResult.overall_score`                                   | `scoringEngine.ts:382`                                     |
| `cap_reason`    | `ScoringResult.score_cap_reason`                                | `scoringEngine.ts:384`                                     |
| `capped`        | `score_cap !== null`                                            | DERIVABLE from `scoringEngine.ts:382`                      |
| `blocker_count` | `hard_blockers.length` or `audit_score_snapshots.blocker_count` | DERIVABLE from `scoringEngine.ts:367-380` or migration 030 |
| `mentioned`     | `ProbeAIResult.mentioned`                                       | OBSERVED VALUE — preserve boolean                          |
| `cited`         | `ProbeAIResult.cited`                                           | OBSERVED VALUE — preserve boolean                          |

### YELLOW — Requires explicit architectural/product decision

| Field                 | Reason                                                                                       |
| --------------------- | -------------------------------------------------------------------------------------------- |
| `raw_score`           | Requires modifying `scoringEngine.ts` to expose `uncapped_score`                             |
| `confidence`          | Six different producers with different meanings — requires decision on which to canonicalize |
| `failure_reason`      | Requires defining failure vocabulary distinct from `absenceReason`                           |
| `status`              | Requires defining probe execution status vocabulary                                          |
| `claim_support`       | Requires defining claim concept                                                              |
| `provider_coverage.*` | Requires defining coverage meaning                                                           |

### RED — Do not implement

| Field                 | Reason                                                              |
| --------------------- | ------------------------------------------------------------------- |
| `provider_name`       | DUPLICATE of `provider`                                             |
| `cited_url`           | DUPLICATE of `CitationEvidence.source_url`                          |
| `cited_passage`       | DUPLICATE of `CitationEvidence.quoted_text`                         |
| `evidence_id`         | DUPLICATE of `citation_ledger.id` / `citation_ledger.evidence_hash` |
| `raw_response_hash`   | DUPLICATE of `citation_ledger.evidence_hash`                        |
| `public_report_gates` | SEPARATE CONCERN — not canonical evidence                           |

---

## Section 16 — Recommended Next Phase

The recommended next phase is **Phase 9 — Existing Model Extension Decision Gate**.

This phase should:

1. **Determine whether the existing evidence model should be extended** to include the YELLOW fields (`raw_score`, `confidence`, `failure_reason`, `status`, `claim_support`, `provider_coverage.*`).

2. **Eliminate the RED duplicates** by removing `provider_name`, `cited_url`, `cited_passage`, `evidence_id`, `raw_response_hash` from the proposed canonical contract.

3. **Fix the build architecture** to ensure clean checkout reproducibility.

4. **Make product/methodology decisions** for the YELLOW fields before any implementation.

**Do not automatically recommend implementation.** The existing evidence model is already canonical. The proposed `CanonicalEvidenceRecord` should be either:

- Eliminated (reuse existing types)
- Reduced to only the GREEN fields
- Extended only after product decisions for YELLOW fields

---

## Final Quality Statement

This phase has established:

1. **The repository already has a canonical evidence model** (`RawEvidence`, `CitationEvidence`, `EntityEvidence`, `EvidenceProof`, `citation_ledger`).

2. **The proposed `CanonicalEvidenceRecord` would be a second evidence model** that duplicates 5 existing fields and introduces 5 new product requirements.

3. **Only 10 of 22 proposed fields are immediately implementable** without product/methodology decisions.

4. **7 fields are blocked** pending product decisions.

5. **5 fields are duplicates** and should be eliminated.

6. **The build architecture has a real defect** that should be fixed independently.

**No implementation changes are authorized.** The next phase should focus on:

1. Eliminating duplicates
2. Making product decisions for blocked fields
3. Fixing the build architecture
4. Extending the existing model only where necessary
