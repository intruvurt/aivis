# Phase 4 — Contract Reconciliation Report

## Executive Summary

This document reconciles the canonical evidence-backed audit result contract with the existing production system. **No implementation changes are made.** The goal is to establish the existing truth before any wiring occurs.

**Key finding:** The canonical contract currently has **zero authority over actual audits**. The production pipeline continues to use existing structures. Reconciliation must happen before integration.

---

## Section 1 — Existing Production Data Model

### 1.1 Probe Execution (`server/src/services/existenceProbe.ts`)

**Authoritative types:**

```typescript
// ProbeProviderSlot — defines each probe target
interface ProbeProviderSlot {
  engineLabel:
    "chatgpt" | "claude" | "google_ai" | "perplexity" | "xai" | "glm";
  modelId: string;
  directKeyEnv:
    "OPENAI_API_KEY" | "ANTHROPIC_API_KEY" | "GEMINI_API_KEY" | null;
  openRouterModel: string;
  timeoutMs: number;
}

// ProbeAIResult — output of a single AI probe
interface ProbeAIResult {
  model: string;
  engine?: ProbeEngine;
  via?: "direct" | "openrouter";
  mentioned: boolean;
  cited: boolean;
  position: number | null;
  excerpt: string | null;
  competitorsInstead: string[];
  confidence: number;
  absenceReason: string | null;
  rawResponse: string;
}

// ProbeWebResult — output of a web search probe
interface ProbeWebResult {
  engine: "ddg" | "bing";
  mentioned: boolean;
  position: number | null;
  url: string | null;
  title: string | null;
  snippet: string | null;
  competitorsDomains: string[];
}

// ProbeResult — aggregated result for a single query
interface ProbeResult {
  query: string;
  queryType: "direct" | "intent" | "comparative" | "long_tail";
  queryRationale: string;
  brandName: string;
  url: string;
  mentioned: boolean;
  cited: boolean;
  overallConfidence: number;
  dominantPosition: number | null;
  bestExcerpt: string | null;
  absenceReason: string | null;
  competitorsDomains: string[];
  webResults: ProbeWebResult[];
  aiResults: ProbeAIResult[];
  probed_at: string;
}
```

### 1.2 Scoring (`server/src/services/scoringEngine.ts`)

**Authoritative types:**

```typescript
// SSFREvidenceItem — input to scoring
interface SSFREvidenceItem {
  evidence_key: string;
  status: "present" | "partial" | "missing" | "invalid";
  confidence: number;
  // ... additional fields
}

// ScoringResult — output of scoring
interface ScoringResult {
  overall: number;
  category_grades: Array<{ label: string; score: number; grade: string }>;
  // ... additional fields
}
```

**Hard-blocker caps (avs-v3 spec):**

- 1 blocker → composite capped at 79
- 3+ blockers → composite capped at 59

### 1.3 Persistence (`server/src/services/auditPersistenceService.ts`)

**Database table:** `audits`

**Key columns:**

- `id` (UUID)
- `user_id`
- `url`
- `visibility_score` (integer)
- `result` (JSONB) — contains the full audit result
- `content_hash`
- `status`
- `created_at`

### 1.4 API Response (`server/src/services/auditFormatter.ts`)

**Authoritative type:**

```typescript
interface AuditApiResponse {
  ok: boolean;
  version: string;
  cached: boolean;
  timestamp: string;
  url?: string;
  generated_from?: ScoreAncestry;
  scores?: Record<string, unknown>;
  categories?: Record<string, unknown>[];
  evidence?: Record<string, unknown>[];
  recommendations?: Record<string, unknown>[];
  causalContext?: CausalContext;
  voiceExplanations?: Partial<Record<AudienceRole, VoiceSpecificExplanation>>;
  raw?: Record<string, unknown>;
  entity_intro?: {
    text: string;
    name?: string;
    niche?: string;
    audience?: string[];
    confidence?: number;
  };
}
```

### 1.5 Public Report (`server/src/services/publicReportLinks.ts`)

**Authoritative functions:**

```typescript
function scoreBand(
  score: number,
): "exceptional" | "strong" | "partial" | "invisible";
function generateReportTitle(data: ReportAuditData): string;
function generateReportSummary(data: ReportAuditData): string;
function generateHeadline(data: ReportAuditData): string;
function generateShareMessage(data: ReportAuditData, slug: string): string;
```

**ReportAuditData:**

```typescript
interface ReportAuditData {
  entityName: string;
  score: number;
  citationRate?: number;
  authoritySources?: number;
  topGap?: string;
  topModel?: string;
}
```

---

## Section 2 — Canonical Contract Mapping

| Canonical Field       | Existing Source                                    | Transformation Required?             | Verified? |
| --------------------- | -------------------------------------------------- | ------------------------------------ | --------- |
| `evidence_id`         | None — not generated                               | Yes — must be created                | ❌        |
| `provider`            | `ProbeAIResult.engine` + `ProbeAIResult.via`       | Yes — collapse two fields into one   | ❌        |
| `provider_name`       | `ProbeAIResult.engine`                             | Direct mapping                       | ✅        |
| `model_id`            | `ProbeAIResult.model`                              | Direct mapping                       | ✅        |
| `query`               | `ProbeResult.query`                                | Direct mapping                       | ✅        |
| `raw_response_hash`   | None — not generated                               | Yes — must be created                | ❌        |
| `status`              | Inferred from `rawResponse.length > 0`             | Yes — explicit status field          | ❌        |
| `timestamp`           | `ProbeResult.probed_at`                            | Direct mapping                       | ✅        |
| `failure_reason`      | `ProbeAIResult.absenceReason`                      | Direct mapping                       | ✅        |
| `mentioned`           | `ProbeAIResult.mentioned`                          | Direct mapping                       | ✅        |
| `cited`               | `ProbeAIResult.cited`                              | Direct mapping                       | ✅        |
| `cited_url`           | `ProbeWebResult.url`                               | Cross-source mapping                 | ⚠️        |
| `cited_passage`       | `ProbeAIResult.excerpt` / `ProbeWebResult.snippet` | Cross-source mapping                 | ⚠️        |
| `claim_support`       | None — not generated                               | Yes — must be created                | ❌        |
| `confidence`          | `ProbeAIResult.confidence`                         | Direct mapping                       | ✅        |
| `raw_score`           | None — not exposed                                 | Yes — scoring engine doesn't produce | ❌        |
| `final_score`         | `ScoringResult.overall`                            | Direct mapping                       | ✅        |
| `capped`              | None — not exposed                                 | Yes — scoring engine doesn't produce | ❌        |
| `cap_reason`          | None — not exposed                                 | Yes — scoring engine doesn't produce | ❌        |
| `blocker_count`       | None — not exposed                                 | Yes — scoring engine doesn't produce | ❌        |
| `provider_coverage`   | None — not computed                                | Yes — must be computed               | ❌        |
| `public_report_gates` | None — not computed                                | Yes — must be computed               | ❌        |

**Summary:** 11 of 22 canonical fields have no existing source. These must be created or the canonical contract must be reduced.

---

## Section 3 — Provider Execution Truth

### 3.1 Per-Provider Execution Matrix

| Provider   | Configured Model                | Direct Key Env      | OpenRouter Model                | Transport (when direct key present) | Transport (when direct key absent) | Execution Function                            |
| ---------- | ------------------------------- | ------------------- | ------------------------------- | ----------------------------------- | ---------------------------------- | --------------------------------------------- |
| chatgpt    | `openai/gpt-4o-mini-2024-07-18` | `OPENAI_API_KEY`    | `openai/gpt-4o-mini-2024-07-18` | `direct` (OpenAI API)               | `openrouter`                       | `callOpenAIDirect()` or `callAIProvider()`    |
| claude     | `anthropic/claude-sonnet-4.5`   | `ANTHROPIC_API_KEY` | `anthropic/claude-sonnet-4.5`   | `direct` (Anthropic API)            | `openrouter`                       | `callAnthropicDirect()` or `callAIProvider()` |
| google_ai  | `google/gemini-2.5-flash`       | `GEMINI_API_KEY`    | `google/gemini-2.5-flash`       | `direct` (Gemini API)               | `openrouter`                       | `callGeminiDirect()` or `callAIProvider()`    |
| perplexity | `perplexity/sonar`              | `null`              | `perplexity/sonar`              | **N/A — never direct**              | `openrouter`                       | `callAIProvider()` only                       |
| xai        | `x-ai/grok-4.3`                 | `null`              | `x-ai/grok-4.3`                 | **N/A — never direct**              | `openrouter`                       | `callAIProvider()` only                       |
| glm        | `z-ai/glm-5.2`                  | `null`              | `z-ai/glm-5.2`                  | **N/A — never direct**              | `openrouter`                       | `callAIProvider()` only                       |

### 3.2 Provider Identity Distinction

The canonical contract must distinguish:

```
provider = perplexity
transport = openrouter
model = perplexity/sonar
```

versus:

```
provider = perplexity
transport = direct
model = sonar
```

**Current state:** `ProbeAIResult.via` records transport, but `ProbeAIResult.engine` is the provider label. These are separate fields in the existing model.

**Canonical contract issue:** The current `CanonicalProviderTransport` type conflates provider and transport into a single field. This must be split.

### 3.3 Fallback Behavior

| Condition                             | Fallback                                                     |
| ------------------------------------- | ------------------------------------------------------------ |
| Direct key present, direct call fails | OpenRouter with same model                                   |
| Direct key absent                     | OpenRouter with same model                                   |
| OpenRouter call fails                 | `probeAIFallback()` returns `mentioned: false, cited: false` |
| All probes fail                       | Web search fallback (`scrapeSearchRaw`)                      |

**Critical finding:** When a probe fails, it returns `mentioned: false, cited: false` — which is **indistinguishable from a successful negative result**. The canonical contract must distinguish these.

---

## Section 4 — Evidence Identity

### 4.1 Current Implementation

The `generateCanonicalEvidenceId()` function uses a hash of:

- provider
- provider_name
- model_id
- query
- **timestamp** ← Problematic
- status

### 4.2 Identity vs Observation

The current implementation conflates two concepts:

| Concept              | Definition                     | Example                                               |
| -------------------- | ------------------------------ | ----------------------------------------------------- |
| Evidence identity    | What the evidence IS           | "ChatGPT was asked 'What is X?' and responded with Y" |
| Observation instance | WHEN the evidence was captured | "Captured at 2026-09-16T12:00:00Z"                    |

**Problem:** Including `timestamp` in the hash means two executions of the same query at different times produce different evidence IDs. This contradicts the requirement that "evidence identity must be immutable and unambiguous."

### 4.3 Proposed Model

Separate:

- `evidence_identity` — stable across executions (hash of provider + model_id + query + status, WITHOUT timestamp)
- `observation_id` — unique per execution (hash of evidence_identity + timestamp)
- `observed_at` — separate field for when the evidence was captured

### 4.4 Identity Inputs

The correct identity inputs depend on what AiVIS considers evidence. Possible inputs:

```
provider
model
query
target
answer
citation
source URL
retrieval context
```

**Decision required:** Which inputs constitute evidence identity? This must be established from the intended evidence ledger semantics before modifying the function.

---

## Section 5 — Score Provenance

### 5.1 Current Scoring Path

```
SSFREvidenceItem[]
    ↓
buildEvidenceMap()
    ↓
category score computation (confidence-weighted mean)
    ↓
composite score (weighted sum of category scores)
    ↓
hard-blocker cap (1 blocker → 79, 3+ blockers → 59)
    ↓
ScoringResult.overall
```

### 5.2 Score Provenance Gap

The current `ScoringResult` type does NOT include:

- `raw_score` (before cap)
- `final_score` (after cap)
- `capped` boolean
- `cap_reason`
- `blocker_count`

**The scoring engine applies the cap but does not expose the cap metadata.**

### 5.3 Required Changes

To produce canonical score provenance, the scoring engine must:

1. Compute `raw_score` before applying caps
2. Compute `final_score` after applying caps
3. Track `capped` boolean
4. Track `cap_reason` ('hard_blocker' | 'none')
5. Track `blocker_count`

**Risk:** Changing the scoring engine output may break existing consumers. This requires careful migration.

---

## Section 6 — Public Claims

### 6.1 Current Public Report Claims

| Claim                           | Source                     | Evidence Requirement     | Current Implementation                    | Canonical Implementation |
| ------------------------------- | -------------------------- | ------------------------ | ----------------------------------------- | ------------------------ |
| "cited across major AI engines" | `publicReportLinks.ts:194` | None — score-band driven | Template copy based on `scoreBand(score)` | Not wired                |
| "strongest on {model}"          | `publicReportLinks.ts:194` | None — data-driven       | Uses `data.topModel`                      | Not wired                |
| "A few structural gaps remain"  | `publicReportLinks.ts:194` | None — template copy     | Hardcoded string                          | Not wired                |
| "Score: {score}/100"            | `publicReportLinks.ts:194` | None — direct value      | Uses `data.score`                         | Not wired                |

### 6.2 Gate Policy Status

The thresholds (≥2 mentioned, ≥1 cited) were **newly introduced** in the previous implementation. They are NOT:

- Existing documented product requirements
- Existing implementation behavior
- Methodology requirements

**The gate policy is not established as canonical business logic.**

### 6.3 Required Progression

```
Observed existing behavior
        ↓
Documented product requirement
        ↓
Explicit methodology decision
        ↓
Versioned gate policy
        ↓
Implementation
        ↓
Tests
```

**Not:**

```
developer chose threshold
        ↓
threshold became "canonical"
        ↓
tests prove threshold
```

---

## Section 7 — Persistence

### 7.1 Current Persistence Path

```
Audit execution
    ↓
ScoringResult
    ↓
auditPersistenceService.persistAuditRecord()
    ↓
INSERT INTO audits (result JSONB)
    ↓
PostgreSQL
```

### 7.2 Canonical Result Persistence Gap

The `result` JSONB column can store the `CanonicalAuditResult`, but:

1. The canonical assembler is not called
2. The persistence service does not know about canonical fields
3. No migration has been created to add canonical-specific columns

### 7.3 Required Changes

To persist canonical results:

1. Call `canonicalResultAssembler.ts` from the production pipeline
2. Include canonical fields in the `result` JSONB
3. Optionally add canonical-specific columns (e.g., `canonical_result JSONB`)

---

## Section 8 — Build Reproducibility

### 8.1 Current State

```
canonicalEvidence.ts (root level)
    ↓
manual tsc
    ↓
canonicalEvidence.js

dist/index.js
    ↓
manual patch
```

### 8.2 Problem

The build script (`shared/scripts/build.cjs`) does NOT compile root-level `.ts` files. The `.js` file was manually compiled, and `dist/index.js` was manually patched.

**Risk:** A clean build, Railway deployment, or CI install could remove the runtime code.

### 8.3 Required Fix

Either:

- Move `canonicalEvidence.ts` to `shared/src/` so the build script picks it up
- OR add explicit compilation of root-level `.ts` files to the build script
- OR create a hand-maintained `.js` file (current approach, fragile)

### 8.4 Reproducibility Test

A clean checkout/build must reproduce the same result:

```
delete generated artifacts
delete node_modules where appropriate
install
build shared
build server
resolve canonical package
run canonical tests
```

---

## Section 9 — Contradictions

### 9.1 Canonical Contract vs Existing Production

| Contradiction                      | Canonical Contract         | Existing Production           |
| ---------------------------------- | -------------------------- | ----------------------------- |
| Evidence ID includes timestamp     | Yes                        | N/A — not generated           |
| Provider/transport in single field | Yes                        | No — separate fields          |
| Score provenance exposed           | Yes                        | No — cap metadata not exposed |
| Gate policy documented             | No — thresholds are ad-hoc | N/A — no gate exists          |
| Canonical result persisted         | Yes                        | No — not called               |

### 9.2 Configuration Drift

| Field                        | RUNTIME_MODEL_PROFILE          | PROBE_PROVIDERS              |
| ---------------------------- | ------------------------------ | ---------------------------- |
| presence                     | `perplexity/sonar`             | `perplexity/sonar` ✅        |
| extraction                   | `google/gemini-2.5-flash-lite` | `google/gemini-2.5-flash` ❌ |
| reasoning/ranking/simulation | `openai/gpt-5-mini`            | N/A ❌                       |

### 9.3 Build Architecture

The canonical contract depends on manually-compiled artifacts that the build system does not reproduce.

---

## Section 10 — Implementation Decisions Requiring Approval

### 10.1 Evidence Identity Inputs

**Decision required:** Which inputs constitute evidence identity?

Options:

- A. provider + model_id + query + status (current, minus timestamp)
- B. provider + model_id + query + target + answer + citation + source URL
- C. provider + model_id + query + retrieval_context

**Recommendation:** Option A is the minimum viable identity. Option B is more robust but requires defining what constitutes "answer" and "citation" in the identity hash.

### 10.2 Provider/Transport Separation

**Decision required:** How to represent provider and transport in the canonical contract?

Options:

- A. Separate `provider` and `transport` fields
- B. Keep single `provider_transport` field with combined values
- C. Use a discriminated union

**Recommendation:** Option A — separate fields. This preserves the existing distinction in `ProbeAIResult.engine` and `ProbeAIResult.via`.

### 10.3 Gate Policy Thresholds

**Decision required:** What are the canonical thresholds for the "cited across major AI engines" gate?

Options:

- A. ≥2 mentioned + ≥1 cited (current implementation)
- B. ≥1 mentioned + ≥1 cited
- C. Configurable per-tier
- D. No gate — always emit the claim

**Recommendation:** This requires product input. The current thresholds are not established as canonical business logic.

### 10.4 Score Provenance Source

**Decision required:** Where should canonical score provenance be computed?

Options:

- A. In `scoringEngine.ts` (modify existing engine)
- B. In a new wrapper that calls `scoringEngine.ts` and adds provenance
- C. In `canonicalResultAssembler.ts` (post-process)

**Recommendation:** Option B — wrapper approach. This avoids modifying the existing scoring engine and preserves backward compatibility.

### 10.5 Build Architecture

**Decision required:** Where should `canonicalEvidence.ts` live?

Options:

- A. `shared/src/canonicalEvidence.ts` (build script picks it up)
- B. `shared/canonicalEvidence.ts` (root level, manual compilation)
- C. New package `@aivis/canonical-evidence`

**Recommendation:** Option A — move to `shared/src/`. This ensures the build system reproduces the artifact.

---

## Conclusion

The canonical evidence-backed audit result contract has been reconciled with the existing production system. The reconciliation reveals:

1. **11 of 22 canonical fields have no existing source** — they must be created or the contract must be reduced.
2. **Provider/transport semantics are conflated** in the canonical contract but separate in production.
3. **Score provenance is not exposed** by the scoring engine.
4. **Gate policy thresholds are ad-hoc** — not established as canonical business logic.
5. **Build architecture is fragile** — depends on manually-compiled artifacts.
6. **Configuration drift exists** between `RUNTIME_MODEL_PROFILE` and `PROBE_PROVIDERS`.

**No implementation changes should be made until the decisions in Section 10 are resolved.** The next phase should focus on:

1. Resolving the evidence identity inputs (Section 10.1)
2. Separating provider/transport fields (Section 10.2)
3. Establishing gate policy thresholds (Section 10.3)
4. Determining score provenance source (Section 10.4)
5. Fixing build architecture (Section 10.5)

The foundation is in place, but the integration requires explicit decisions before wiring.
