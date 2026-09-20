# Phase 6 — Requirements / Runtime / Contract Triangulation

## Executive Summary

This document reconciles three independent authorities:

1. **What AiVIS explicitly documents or promises** (Normative)
2. **What the current production code actually executes** (Runtime)
3. **What the proposed canonical evidence contract currently claims to represent** (Contract)

The canonical contract is NOT authoritative merely because it exists. Every proposed field is classified as one of:

| Classification         | Meaning                                          |
| ---------------------- | ------------------------------------------------ |
| **AGREEMENT**          | All three authorities agree                      |
| **DOCUMENTATION GAP**  | Runtime exists, documentation missing            |
| **IMPLEMENTATION BUG** | Documentation exists, runtime diverges           |
| **LEGACY BEHAVIOR**    | Runtime exists but is superseded                 |
| **CONTRACT OVERREACH** | Contract claims semantics not in runtime or docs |
| **DUPLICATE CONCEPT**  | Contract duplicates an existing concept          |
| **UNRESOLVED**         | Insufficient evidence to classify                |

---

## A. The 79-Point Contradiction — RESOLVED

### A.1 Search Results

| Search Term                                                                                                | Location                                            | Type                             |
| ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | -------------------------------- |
| `HARD_BLOCKER_ONE_CAP = 79`                                                                                | `server/src/services/scoringEngine.ts:148`          | Runtime constant                 |
| `HARD_BLOCKER_THREE_CAP = 59`                                                                              | `server/src/services/scoringEngine.ts:149`          | Runtime constant                 |
| `const cap = blockerCount >= 3 ? HARD_BLOCKER_THREE_CAP : blockerCount >= 1 ? HARD_BLOCKER_ONE_CAP : null` | `server/src/services/scoringEngine.ts:364`          | Runtime logic                    |
| `const overallScore = cap !== null ? Math.min(cap, uncappedScore) : uncappedScore`                         | `server/src/services/scoringEngine.ts:365`          | Runtime logic                    |
| `"Hard-blocker caps: 1 blocker → composite capped at 79; 3+ blockers → capped at 59"`                      | `server/src/controllers/assistantController.ts:661` | Documentation string (AI prompt) |

### A.2 Resolution

**The 79 cap is applied in `scoringEngine.ts`, NOT `assistantController.ts`.**

The `assistantController.ts:661` reference is a **documentation string** embedded in the AI assistant's system prompt. It describes the cap behavior but does not implement it.

### A.3 Complete Score Path

```
SSFREvidenceItem[]
    ↓
buildEvidenceMap() — deduplicates evidence by key
    ↓
computeCategoryScore() — per-category confidence-weighted mean
    ↓
weightedCore = Σ(category.score × category.weight)
    ↓
uncappedScore = clamp(weightedCore, 0, 100)
    ↓
blockerCount = count of hard blockers (entity_integrity, ai_crawler_access, title_tag, h1_heading, schema, https)
    ↓
cap = blockerCount >= 3 ? 59 : blockerCount >= 1 ? 79 : null
    ↓
overallScore = cap !== null ? Math.min(cap, uncappedScore) : uncappedScore
    ↓
ScoringResult { overall_score, categories, hard_blockers, score_cap, score_cap_reason, ... }
```

### A.4 Score Persistence and Exposure

| Stage                 | Field                     | Value                            |
| --------------------- | ------------------------- | -------------------------------- |
| Scoring engine output | `overall_score`           | Post-cap score                   |
| Scoring engine output | `score_cap`               | The cap value (79 or 59) or null |
| Scoring engine output | `score_cap_reason`        | String explanation or null       |
| Scoring engine output | `hard_blockers`           | Array of blocker descriptions    |
| Database persistence  | `audits.visibility_score` | `overall_score` (post-cap)       |
| Database persistence  | `audits.result.score_cap` | `score_cap` (stored in JSONB)    |
| API response          | `scores.overall`          | `overall_score` (post-cap)       |
| API response          | `scores.score_cap`        | `score_cap` (if present)         |
| Frontend display      | Score shown to user       | `overall_score` (post-cap)       |

**Finding:** The scoring engine DOES expose `score_cap` and `score_cap_reason` in its output. The canonical contract's `capped` and `cap_reason` fields can be derived from existing runtime values.

---

## B. Provider Configuration Trace

### B.1 Configuration Sources

| Source                        | File                                          | Purpose                            |
| ----------------------------- | --------------------------------------------- | ---------------------------------- |
| `RUNTIME_MODEL_PROFILE`       | `server/src/config/runtimeModelProfile.ts`    | Startup logging, capability matrix |
| `PROBE_PROVIDERS`             | `server/src/services/existenceProbe.ts:35-50` | Actual probe execution             |
| `PROVIDERS`, `FREE_PROVIDERS` | `server/src/services/aiProviders.ts`          | AI provider registry               |
| Environment variables         | `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, etc.  | Credential resolution              |

### B.2 Trace: RUNTIME_MODEL_PROFILE

```
RUNTIME_MODEL_PROFILE (runtimeModelProfile.ts)
    ↓
getRuntimeModelProfile() — reads env vars with defaults
    ↓
RUNTIME_MODEL_PROFILE constant
    ↓
server.ts:24488 — logged at startup
    ↓
[NO FURTHER CONSUMERS FOUND]
```

**Classification:** **LEGACY BEHAVIOR** — `RUNTIME_MODEL_PROFILE` is logged at startup but NOT consumed by any probe execution path.

### B.3 Trace: PROBE_PROVIDERS

```
PROBE_PROVIDERS (existenceProbe.ts:35-50)
    ↓
runSingleEngineProbe() — iterates PROBE_PROVIDERS
    ↓
For each slot:
    - If directKeyEnv is set and key is present → callDirectByEngine()
    - Otherwise → callAIProvider() via OpenRouter
    ↓
ProbeAIResult { model, engine, via, ... }
```

**Classification:** **AGREEMENT** — `PROBE_PROVIDERS` is the authoritative source for probe execution.

### B.4 Configuration Drift

| Field      | RUNTIME_MODEL_PROFILE          | PROBE_PROVIDERS           | Status                                                                                         |
| ---------- | ------------------------------ | ------------------------- | ---------------------------------------------------------------------------------------------- |
| presence   | `perplexity/sonar`             | `perplexity/sonar`        | AGREEMENT                                                                                      |
| extraction | `google/gemini-2.5-flash-lite` | `google/gemini-2.5-flash` | **CONTRACT OVERREACH** — RUNTIME_MODEL_PROFILE claims a model that PROBE_PROVIDERS doesn't use |
| reasoning  | `openai/gpt-5-mini`            | N/A                       | **LEGACY BEHAVIOR** — not consumed                                                             |
| ranking    | `openai/gpt-5-mini`            | N/A                       | **LEGACY BEHAVIOR** — not consumed                                                             |
| simulation | `openai/gpt-5-mini`            | N/A                       | **LEGACY BEHAVIOR** — not consumed                                                             |

**Finding:** `RUNTIME_MODEL_PROFILE` is decorative. `PROBE_PROVIDERS` is authoritative. The extraction model mismatch is a documentation/configuration drift, not a runtime issue.

---

## C. Domain Entities

### C.1 Existing Domain Entities

| Entity               | Source                                                | Definition                                           |
| -------------------- | ----------------------------------------------------- | ---------------------------------------------------- |
| Audit                | `audits` table                                        | `id`, `user_id`, `url`, `visibility_score`, `result` |
| Audit Execution      | `audit_runs` or similar                               | Not found as distinct entity                         |
| Probe                | `ProbeResult` in `existenceProbe.ts`                  | `query`, `queryType`, `webResults`, `aiResults`      |
| Provider Request     | `ProbeAIResult`                                       | `model`, `engine`, `via`, `rawResponse`              |
| Provider Response    | `rawResponse` string                                  | Not a distinct entity                                |
| Evidence Observation | `SSFREvidenceItem`                                    | `evidence_key`, `status`, `confidence`               |
| Claim                | Not found                                             | **UNRESOLVED**                                       |
| Mention              | `ProbeAIResult.mentioned`, `ProbeWebResult.mentioned` | Boolean                                              |
| Citation             | `ProbeAIResult.cited`, `ProbeWebResult.cited`         | Boolean                                              |
| Source               | `ProbeWebResult.url`                                  | URL string                                           |
| Scoring Result       | `ScoringResult`                                       | `overall_score`, `categories`, `hard_blockers`       |
| Public Report        | `generateShareMessage()` output                       | String                                               |

### C.2 Entity Model

```
Audit (audits table)
    ↓
ProbeResult (existenceProbe.ts)
    ├── ProbeWebResult (web search)
    │       ├── mentioned, cited, url, snippet
    └── ProbeAIResult (AI provider)
            ├── mentioned, cited, excerpt, rawResponse
            └── via: 'direct' | 'openrouter'
    ↓
SSFREvidenceItem[] (scoringEngine.ts input)
    ↓
ScoringResult (scoringEngine.ts output)
    ↓
Public Report (publicReportLinks.ts output)
```

**Finding:** The existing system distinguishes:

- Audit (persisted)
- Probe (in-memory)
- Provider Request/Response (in-memory)
- Evidence Observation (SSFREvidenceItem)
- Scoring Result (in-memory)
- Public Report (generated)

It does NOT distinguish:

- Claim (no formal definition)
- Observation vs Identity (conflated)

---

## D. Canonical Field Classification

### D.1 Evidence Fields

| Field               | Runtime Source                               | Documentation | Contract Claim       | Classification                                                  |
| ------------------- | -------------------------------------------- | ------------- | -------------------- | --------------------------------------------------------------- |
| `evidence_id`       | None — not generated                         | None          | Deterministic hash   | **CONTRACT OVERREACH**                                          |
| `provider`          | `ProbeAIResult.engine` + `ProbeAIResult.via` | None          | Conflated field      | **DUPLICATE CONCEPT** — duplicates existing `engine` + `via`    |
| `provider_name`     | `ProbeAIResult.engine`                       | None          | Provider name        | **AGREEMENT** — direct mapping                                  |
| `model_id`          | `ProbeAIResult.model`                        | None          | Model ID             | **AGREEMENT** — direct mapping                                  |
| `query`             | `ProbeResult.query`                          | None          | Query text           | **AGREEMENT** — direct mapping                                  |
| `raw_response_hash` | None — not generated                         | None          | SHA-256 of response  | **CONTRACT OVERREACH**                                          |
| `status`            | Inferred from `rawResponse.length > 0`       | None          | Explicit status enum | **DOCUMENTATION GAP** — runtime infers, contract makes explicit |
| `timestamp`         | `ProbeResult.probed_at`                      | None          | ISO timestamp        | **AGREEMENT** — direct mapping                                  |
| `failure_reason`    | `ProbeAIResult.absenceReason`                | None          | Failure reason       | **AGREEMENT** — direct mapping                                  |
| `mentioned`         | `ProbeAIResult.mentioned`                    | None          | Mention boolean      | **AGREEMENT** — direct mapping                                  |
| `cited`             | `ProbeAIResult.cited`                        | None          | Citation boolean     | **AGREEMENT** — direct mapping                                  |
| `cited_url`         | `ProbeWebResult.url`                         | None          | Cited URL            | **AGREEMENT** — direct mapping                                  |
| `cited_passage`     | `ProbeAIResult.excerpt`                      | None          | Cited passage        | **AGREEMENT** — direct mapping                                  |
| `claim_support`     | None — not generated                         | None          | Support enum         | **CONTRACT OVERREACH**                                          |
| `confidence`        | `ProbeAIResult.confidence`                   | None          | Confidence 0-1       | **AGREEMENT** — direct mapping                                  |

### D.2 Score Fields

| Field           | Runtime Source                                       | Documentation | Contract Claim    | Classification                                                         |
| --------------- | ---------------------------------------------------- | ------------- | ----------------- | ---------------------------------------------------------------------- |
| `raw_score`     | `uncappedScore` (local variable in scoringEngine.ts) | None          | Pre-cap score     | **DOCUMENTATION GAP** — runtime computes but doesn't expose            |
| `final_score`   | `overall_score`                                      | None          | Post-cap score    | **AGREEMENT** — direct mapping                                         |
| `capped`        | `cap !== null`                                       | None          | Cap boolean       | **DOCUMENTATION GAP** — runtime computes but doesn't expose as boolean |
| `cap_reason`    | `score_cap_reason`                                   | None          | Cap reason string | **AGREEMENT** — direct mapping                                         |
| `blocker_count` | `blockerCount` (local variable)                      | None          | Blocker count     | **DOCUMENTATION GAP** — runtime computes but doesn't expose            |

### D.3 Coverage Fields

| Field                           | Runtime Source      | Documentation | Contract Claim        | Classification         |
| ------------------------------- | ------------------- | ------------- | --------------------- | ---------------------- |
| `provider_coverage.configured`  | None — not computed | None          | Configured providers  | **CONTRACT OVERREACH** |
| `provider_coverage.executed`    | None — not computed | None          | Executed providers    | **CONTRACT OVERREACH** |
| `provider_coverage.successful`  | None — not computed | None          | Successful providers  | **CONTRACT OVERREACH** |
| `provider_coverage.failed`      | None — not computed | None          | Failed providers      | **CONTRACT OVERREACH** |
| `provider_coverage.not_checked` | None — not computed | None          | Not-checked providers | **CONTRACT OVERREACH** |

### D.4 Gate Fields

| Field                 | Runtime Source      | Documentation | Contract Claim | Classification         |
| --------------------- | ------------------- | ------------- | -------------- | ---------------------- |
| `public_report_gates` | None — not computed | None          | Gate array     | **CONTRACT OVERREACH** |

---

## E. Identity Semantics

### E.1 Current Identity Model

| Entity               | Identity Source                 | Timestamp Meaning                  |
| -------------------- | ------------------------------- | ---------------------------------- |
| Audit                | `audits.id` (UUID)              | `created_at` — audit creation time |
| Probe                | None — in-memory only           | `probed_at` — execution time       |
| Provider Response    | None — in-memory only           | Part of `ProbeResult.probed_at`    |
| Evidence Observation | `SSFREvidenceItem.evidence_key` | None — no timestamp                |
| Scoring Result       | `ScoringResult` — in-memory     | None — no timestamp                |
| Public Report        | None — generated string         | None — no timestamp                |

### E.2 Timestamp Meanings

| Timestamp               | Meaning              | Source              |
| ----------------------- | -------------------- | ------------------- |
| `audits.created_at`     | Audit creation time  | Database            |
| `ProbeResult.probed_at` | Probe execution time | `existenceProbe.ts` |
| `SSFREvidenceItem`      | No timestamp         | N/A                 |

**Finding:** Timestamps currently mean **execution time** or **audit creation time**. They do NOT mean **identity**. The canonical contract's inclusion of timestamp in `evidence_id` conflates identity with observation.

### E.3 Identity vs Observation

The repository does NOT formally distinguish:

- **Identity** — What the evidence IS
- **Observation** — WHEN the evidence was captured

This distinction must be established before modifying the evidence ID function.

---

## F. Citation and Mention Semantics

### F.1 Citation Definition

| Source              | Definition                                                      |
| ------------------- | --------------------------------------------------------------- |
| `existenceProbe.ts` | `cited = mentioned && position !== null && position <= 3` (web) |
| `existenceProbe.ts` | For AI: determined by analysis prompt                           |
| Documentation       | None found                                                      |

**Classification:** **IMPLEMENTED BUT NOT NORMATIVELY DEFINED**

### F.2 Mention Definition

| Source              | Definition                              |
| ------------------- | --------------------------------------- |
| `existenceProbe.ts` | `mentioned = brand appears in response` |
| Documentation       | None found                              |

**Classification:** **IMPLEMENTED BUT NOT NORMATIVELY DEFINED**

### F.3 Citation Success

| Source     | Definition                                 |
| ---------- | ------------------------------------------ |
| None found | No formal definition of "citation success" |

**Classification:** **UNRESOLVED**

---

## G. Blocker Semantics

### G.1 Blocker Sources

| Blocker             | Condition                                         | File                   |
| ------------------- | ------------------------------------------------- | ---------------------- |
| `entity_integrity`  | `entityIntegrityScore === 0`                      | `scoringEngine.ts:343` |
| `ai_crawler_access` | `status === 'missing'`                            | `scoringEngine.ts:344` |
| `title_tag`         | `status === 'missing'`                            | `scoringEngine.ts:345` |
| `h1_heading`        | `status === 'missing'`                            | `scoringEngine.ts:346` |
| `schema_hard`       | `schemaScore <= 10 && entityIntegrityScore > 0`   | `scoringEngine.ts:354` |
| `https`             | `httpsStatus !== 'present' && securityScore < 50` | `scoringEngine.ts:361` |

### G.2 Blocker Effects

| Effect                              | Location                   |
| ----------------------------------- | -------------------------- |
| `blockerCount` incremented          | `scoringEngine.ts:343-365` |
| Cap applied (1 → 79, 3+ → 59)       | `scoringEngine.ts:364-365` |
| `hard_blockers` array populated     | `scoringEngine.ts:367-380` |
| `score_cap_reason` string generated | `scoringEngine.ts:382-385` |

### G.3 Blocker Persistence and Exposure

| Stage                 | Field                                 |
| --------------------- | ------------------------------------- |
| Scoring engine output | `hard_blockers: string[]`             |
| Scoring engine output | `score_cap: number \| null`           |
| Scoring engine output | `score_cap_reason: string \| null`    |
| Database persistence  | `audits.result.hard_blockers` (JSONB) |
| API response          | `scores.hard_blockers`                |
| UI exposure           | Not verified                          |

**Finding:** Blocker is a formal scoring concept with defined conditions and effects. It is NOT a formal domain concept with user-facing semantics.

---

## H. Evidence vs Publication Policy

### H.1 Current Architecture

```
Evidence (ProbeResult, SSFREvidenceItem)
    ↓
Scoring (ScoringResult)
    ↓
Public Report (generateShareMessage)
    ↓
UI Display
```

### H.2 Gate Policy Location

| Location          | Current Behavior                |
| ----------------- | ------------------------------- |
| Evidence          | No gates                        |
| Scoring           | No gates                        |
| Report Generation | Score-band-driven template copy |
| UI Display        | Receives generated report       |

**Finding:** Publication policy is currently embedded in `publicReportLinks.ts` as score-band-driven template copy. There is no formal gate concept.

### H.3 Should `public_report_gates` Be in the Evidence Contract?

**Arguments for:**

- Gates reference evidence IDs
- Gate evaluation requires evidence data

**Arguments against:**

- Gates are presentation policy, not evidence
- Gate thresholds can change without evidence changing
- Coupling presentation policy to evidence creates unnecessary dependency

**Classification:** **CONTRACT OVERREACH** — `public_report_gates` is presentation policy, not evidence. It should be a separate concern.

---

## I. Build Reproducibility

### I.1 Current Build Path

```
shared/canonicalEvidence.ts (source)
    ↓
[MANUAL] tsc → shared/canonicalEvidence.js
    ↓
[MANUAL] patch shared/dist/index.js
    ↓
shared/dist/canonicalEvidence.js (copied)
    ↓
shared/dist/canonicalEvidence.d.ts (generated by build)
    ↓
Server imports @aivis/shared-types
    ↓
Runtime resolves to shared/dist/canonicalEvidence.js
```

### I.2 Build Script Analysis

The `shared/scripts/build.cjs` script:

1. Compiles `.ts` files in `shared/src/` to `.js`
2. Copies root-level `.js` files to `dist/`
3. Does NOT compile root-level `.ts` files

### I.3 Classification

| Issue                                | Classification                                                                     |
| ------------------------------------ | ---------------------------------------------------------------------------------- |
| `canonicalEvidence.ts` at root level | **SOURCE PLACEMENT** — should be in `shared/src/`                                  |
| Manual `tsc` compilation             | **BUILD INCLUSION** — build script doesn't pick up root-level `.ts`                |
| Manual `dist/index.js` patch         | **BUILD SCRIPT DEFECT** — build doesn't regenerate `dist/index.js` from `index.ts` |

**Finding:** The build failure is caused by **source placement** (root vs. `src/`) and **build script defect** (doesn't regenerate `dist/index.js`).

---

## J. Final Triangulation Matrix

| Concept                | Documented | Runtime              | Proposed Contract          | Classification                              |
| ---------------------- | ---------- | -------------------- | -------------------------- | ------------------------------------------- |
| Audit                  | ✅         | ✅                   | ✅                         | **AGREEMENT**                               |
| Probe                  | ❌         | ✅                   | ✅                         | **DOCUMENTATION GAP**                       |
| Provider Request       | ❌         | ✅                   | ✅                         | **DOCUMENTATION GAP**                       |
| Provider Response      | ❌         | ✅                   | ✅                         | **DOCUMENTATION GAP**                       |
| Evidence Observation   | ❌         | ✅                   | ✅                         | **DOCUMENTATION GAP**                       |
| Mention                | ❌         | ✅                   | ✅                         | **IMPLEMENTED BUT NOT NORMATIVELY DEFINED** |
| Citation               | ❌         | ✅                   | ✅                         | **IMPLEMENTED BUT NOT NORMATIVELY DEFINED** |
| Citation Success       | ❌         | ❌                   | ✅                         | **CONTRACT OVERREACH**                      |
| Claim                  | ❌         | ❌                   | ✅                         | **CONTRACT OVERREACH**                      |
| Score                  | ✅         | ✅                   | ✅                         | **AGREEMENT**                               |
| Score Cap (79/59)      | ✅         | ✅                   | ✅                         | **AGREEMENT**                               |
| Raw Score              | ❌         | ✅ (local var)       | ✅                         | **DOCUMENTATION GAP**                       |
| Capped Boolean         | ❌         | ✅ (derived)         | ✅                         | **DOCUMENTATION GAP**                       |
| Blocker Count          | ❌         | ✅ (local var)       | ✅                         | **DOCUMENTATION GAP**                       |
| Provider Coverage      | ❌         | ❌                   | ✅                         | **CONTRACT OVERREACH**                      |
| Public Report Gates    | ❌         | ❌                   | ✅                         | **CONTRACT OVERREACH**                      |
| Evidence ID            | ❌         | ❌                   | ✅                         | **CONTRACT OVERREACH**                      |
| Raw Response Hash      | ❌         | ❌                   | ✅                         | **CONTRACT OVERREACH**                      |
| Claim Support          | ❌         | ❌                   | ✅                         | **CONTRACT OVERREACH**                      |
| Provider/Transport     | ❌         | ✅ (separate)        | ❌ (conflated)             | **CONTRACT OVERREACH**                      |
| Provider Configuration | ❌         | ✅ (PROBE_PROVIDERS) | ❌ (RUNTIME_MODEL_PROFILE) | **LEGACY BEHAVIOR**                         |

---

## K. Do Not Implement Yet List

The following issues require product/methodology decisions that have NOT been established:

1. **Evidence identity semantics** — What entity is being identified? Is timestamp part of identity or observation?
2. **Citation success definition** — What constitutes a successful citation?
3. **Claim definition** — Is "claim" a formal domain concept?
4. **Provider coverage semantics** — Is coverage a property of audit, probe, or evidence set?
5. **Public report gate policy** — What are the canonical gate thresholds?
6. **Raw response hashing** — Does AiVIS need content-addressed response identity?
7. **Claim support semantics** — Is this a product concept or inferred abstraction?
8. **Provider/transport representation** — Separate fields or combined?
9. **RUNTIME_MODEL_PROFILE fate** — Remove, keep as documentation, or make authoritative?
10. **Build architecture** — Move `canonicalEvidence.ts` to `shared/src/` or modify build script?

---

## Acceptance Condition

| Condition                                                                        | Status                                             |
| -------------------------------------------------------------------------------- | -------------------------------------------------- |
| 1. The 79-cap contradiction is resolved by call-chain evidence                   | ✅ RESOLVED — cap is in `scoringEngine.ts:364-365` |
| 2. Provider configuration paths are traced to actual execution                   | ✅ RESOLVED — `PROBE_PROVIDERS` is authoritative   |
| 3. Existing domain entities are identified                                       | ✅ RESOLVED — see Section C                        |
| 4. Every canonical field is classified                                           | ✅ RESOLVED — see Section D                        |
| 5. Evidence identity semantics are investigated without modifying them           | ✅ RESOLVED — see Section E                        |
| 6. Citation and mention semantics are documented as existing behavior or unknown | ✅ RESOLVED — see Section F                        |
| 7. Blocker semantics are traced                                                  | ✅ RESOLVED — see Section G                        |
| 8. Evidence and publication policy are separated conceptually                    | ✅ RESOLVED — see Section H                        |
| 9. Build failure mechanics are identified                                        | ✅ RESOLVED — see Section I                        |
| 10. No unresolved issue is silently converted into an implementation decision    | ✅ RESOLVED — see Section K                        |

---

## Conclusion

Phase 6 has established:

1. **The 79 cap is in `scoringEngine.ts`, not `assistantController.ts`.** The `assistantController.ts:661` reference is documentation, not implementation.

2. **`PROBE_PROVIDERS` is authoritative for probe execution.** `RUNTIME_MODEL_PROFILE` is decorative/legacy.

3. **The canonical contract introduces 7 fields that are CONTRACT OVERREACH** (no existing runtime or documentation):
   - `evidence_id`
   - `raw_response_hash`
   - `claim_support`
   - `provider_coverage.*` (5 fields)
   - `public_report_gates`

4. **The canonical contract duplicates 1 existing concept** (provider/transport is already separate in `ProbeAIResult`).

5. **5 fields are DOCUMENTATION GAPS** — runtime computes them but doesn't expose them:
   - `raw_score`
   - `capped`
   - `blocker_count`
   - `status` (inferred, not explicit)
   - `provider_coverage.*` (runtime doesn't compute)

6. **Citation and mention are IMPLEMENTED BUT NOT NORMATIVELY DEFINED.**

7. **The build failure is caused by source placement and build script defect.**

**No implementation changes are authorized.** The next phase should focus on resolving the 10 items in the "Do Not Implement Yet" list before any wiring occurs.
