# Phase 7 — Canonical Domain Contract Decision Gate

## Executive Summary

This document resolves the genuine semantic gaps identified in Phase 6 by tracing user-visible semantics across the full stack (backend, frontend, API, database, reports, analytics). It does NOT implement anything. It establishes what the canonical contract should represent based on existing evidence.

**Key finding:** The repository contains implicit semantic distinctions that are not captured in TypeScript types. These distinctions are revealed by tracing user-visible behavior across layers.

---

## A. Evidence Domain

### A.1 What "Evidence" Means in the Existing System

| Layer                 | Evidence Concept                                                                              | Source                       |
| --------------------- | --------------------------------------------------------------------------------------------- | ---------------------------- |
| Backend (scoring)     | `SSFREvidenceItem` with `evidence_key`, `status`, `confidence`                                | `scoringEngine.ts`           |
| Backend (probes)      | `ProbeResult` with `webResults`, `aiResults`                                                  | `existenceProbe.ts`          |
| Backend (persistence) | `audits.result` JSONB containing evidence arrays                                              | `auditPersistenceService.ts` |
| Frontend (display)    | `evidenceList` with `id`, `type`, `confidence`, `source_url`, `hash`, `observed_at`           | `AuditReport.tsx`            |
| Frontend (public)     | `EvidenceTeaserItem` with `evidence_id`, `status`, `title`, `preview_excerpt`, `trace_locked` | `PublicReportPage.tsx`       |

### A.2 Evidence vs Observation vs Execution vs Response

| Concept         | Definition                                                | Evidence                    |
| --------------- | --------------------------------------------------------- | --------------------------- |
| **Evidence**    | A verified observation that contributes to scoring        | `SSFREvidenceItem`          |
| **Observation** | A single capture event (what happened at a point in time) | `ProbeResult.probed_at`     |
| **Execution**   | The act of running a probe                                | `runSingleEngineProbe()`    |
| **Response**    | The raw output from a provider                            | `ProbeAIResult.rawResponse` |

**Finding:** The existing system distinguishes these concepts implicitly:

- Evidence is a **scored observation** (SSFREvidenceItem)
- Observation is a **timestamped capture** (probed_at)
- Execution is a **function call** (runSingleEngineProbe)
- Response is a **raw payload** (rawResponse)

**Decision:** The canonical contract should preserve this distinction. Evidence records should reference observations, not replace them.

---

## B. Identity Domain

### B.1 What Receives Stable Identity

| Entity               | Identity Source                 | Stable?            | Timestamp Meaning               |
| -------------------- | ------------------------------- | ------------------ | ------------------------------- |
| Audit                | `audits.id` (UUID)              | ✅ Yes             | `created_at` — audit creation   |
| Probe                | None — in-memory only           | ❌ No              | `probed_at` — execution time    |
| Provider Response    | None — in-memory only           | ❌ No              | Part of `ProbeResult.probed_at` |
| Evidence Observation | `SSFREvidenceItem.evidence_key` | ✅ Yes (key-based) | None — no timestamp             |
| Scoring Result       | None — in-memory only           | ❌ No              | None                            |
| Public Report        | None — generated string         | ❌ No              | None                            |

### B.2 Frontend Evidence Identity

The frontend `evidenceList` uses:

- `id` — string identifier
- `hash` — content hash
- `observed_at` — timestamp

**Finding:** The frontend already has a concept of evidence identity with `id`, `hash`, and `observed_at` as separate fields. This is a **user-visible semantic distinction** that the canonical contract should preserve.

### B.3 Identity Decision

**Decision:** Evidence identity should be:

- **Stable** across re-audits (same evidence_key → same identity)
- **Separate** from observation timestamp
- **Separate** from content hash

The canonical contract should NOT collapse identity, observation, and content hash into one field.

---

## C. Provider Provenance

### C.1 What the Frontend Exposes

The frontend `evidenceList` shows:

- `type` — evidence type
- `source_url` — URL of the source
- `source_kind` — kind of source

**Finding:** The frontend already distinguishes source URL and source kind. This is a **user-visible semantic distinction**.

### C.2 Provider/Transport/Model Distinction

The existing `ProbeAIResult` has:

- `engine` — which AI service (chatgpt, claude, google_ai, perplexity, xai, glm)
- `via` — how it was called (direct, openrouter)
- `model` — which model was used

**Finding:** These are three distinct dimensions:

- **Provider** = which AI service (perplexity)
- **Transport** = how it was called (openrouter)
- **Model** = which model (perplexity/sonar)

The canonical contract's `CanonicalProviderTransport` type conflates provider and transport. This is a **loss-of-information defect**.

### C.3 Provider Provenance Decision

**Decision:** The canonical contract should preserve three separate fields:

- `provider` — which AI service
- `transport` — how it was called
- `model_id` — which model

---

## D. Score Provenance

### D.1 What the Scoring Engine Exposes

The `ScoringResult` includes:

- `overall_score` — post-cap score
- `score_cap` — the cap value (79 or 59) or null
- `score_cap_reason` — string explanation or null
- `hard_blockers` — array of blocker descriptions
- `categories` — per-category scores

### D.2 What the Frontend Displays

The frontend `scoreBreakdown` shows:

- `score` — per-category score
- `confidence` — confidence value

**Finding:** The frontend does NOT display:

- Raw score (pre-cap)
- Cap status
- Cap reason
- Blocker count

This is a **user-visible gap** — users see the capped score but not why it was capped.

### D.3 Score Provenance Decision

**Decision:** The canonical contract should expose:

- `raw_score` — pre-cap score (derived from `uncappedScore` in scoringEngine.ts)
- `final_score` — post-cap score (derived from `overall_score`)
- `capped` — boolean (derived from `score_cap !== null`)
- `cap_reason` — string (derived from `score_cap_reason`)
- `blocker_count` — number (derived from `hard_blockers.length`)

These can be **derived** from existing runtime values without modifying the scoring engine.

---

## E. Blocker Domain

### E.1 What "Blocker" Means

| Layer             | Blocker Concept                                           | Source             |
| ----------------- | --------------------------------------------------------- | ------------------ |
| Backend (scoring) | `hard_blockers: string[]` — array of blocker descriptions | `scoringEngine.ts` |
| Backend (scoring) | `blockerCount` — local variable, not exposed              | `scoringEngine.ts` |
| Frontend          | Not displayed                                             | N/A                |

### E.2 Blocker vs Score Intermediate

**Finding:** Blocker is currently a **scoring intermediate** — it affects the cap but is not exposed as a canonical audit-result property.

### E.3 Blocker Decision

**Decision:** Blocker count should be exposed as a canonical audit-result property because:

1. It affects the final score (cap)
2. It is user-relevant (explains why score is capped)
3. It can be derived from existing `hard_blockers.length`

---

## F. Citation and Mention Methodology

### F.1 What the Frontend Says

The frontend `AuditReport.tsx` displays:

- Evidence with `type` field
- Recommendations with `text` field
- Score breakdown

**Finding:** The frontend does NOT explicitly distinguish "mention" from "citation" in user-visible copy. The backend has these as booleans, but the frontend does not surface them as separate concepts.

### F.2 What the Public Report Says

The public report (`publicReportLinks.ts`) uses:

- "cited across major AI engines" — score-band-driven
- "strongest on {model}" — data-driven
- "A few structural gaps remain" — hardcoded

**Finding:** The public report conflates "mention" and "citation" into a single "cited" claim. There is no user-visible distinction between:

- Model mentioned the brand
- Model cited the brand with a URL
- Model attributed the brand as a source

### F.3 Citation/Mention Decision

**Decision:** The canonical contract should NOT yet convert booleans into methodology claims. The distinction between:

- Mention (brand appears in response)
- Citation (brand appears with URL)
- Attribution (brand is identified as the source)

must be established as a product/methodology decision before any public claim is made.

---

## G. Public Reporting

### G.1 Evidence vs Publication Policy

The existing architecture:

```
Evidence → Scoring → Public Report (score-band copy)
```

**Finding:** Publication policy is currently embedded in `publicReportLinks.ts` as score-band-driven template copy. There is no formal gate concept.

### G.2 Gate Policy Decision

**Decision:** `public_report_gates` should remain **separate from the evidence contract**. Gates are presentation policy, not evidence. They should be a separate concern that references evidence IDs but does not embed them.

---

## H. Provider Coverage

### H.1 What "Coverage" Could Mean

| Interpretation               | Definition                              |
| ---------------------------- | --------------------------------------- |
| Configured providers         | Providers listed in configuration       |
| Attempted providers          | Providers where execution was attempted |
| Successful providers         | Providers that returned a response      |
| Available providers          | Providers with valid credentials        |
| Evidence-producing providers | Providers that contributed evidence     |
| Citation-producing providers | Providers that produced citations       |

**Finding:** "Coverage" is ambiguous. The existing system does not define what coverage means.

### H.2 Coverage Decision

**Decision:** Provider coverage should NOT be created as a single field. If coverage is needed, it should be:

- Explicitly defined (which interpretation?)
- Derived from existing runtime values
- Separate from the evidence record

---

## I. Build Architecture

### I.1 Current State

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

### I.2 Build Issue Classification

| Issue                                | Classification          |
| ------------------------------------ | ----------------------- |
| `canonicalEvidence.ts` at root level | **SOURCE PLACEMENT**    |
| Manual `tsc` compilation             | **BUILD INCLUSION**     |
| Manual `dist/index.js` patch         | **BUILD SCRIPT DEFECT** |

### I.3 Build Decision

**Decision:** The build issue should be handled separately. The acceptance criterion is:

> **A clean checkout must deterministically produce every runtime artifact required by server execution.**

The fix should follow the existing shared-package build architecture, not redesign it.

---

## J. Final Decision Matrix

### Decision: Evidence Domain

| Field                      | Value                                                                      |
| -------------------------- | -------------------------------------------------------------------------- |
| **Authoritative source**   | Existing runtime (SSFREvidenceItem, ProbeResult)                           |
| **Existing requirement**   | Evidence is a scored observation                                           |
| **Current implementation** | Evidence is conflated with observation                                     |
| **Required action**        | Preserve distinction: evidence references observation, does not replace it |

### Decision: Identity

| Field                      | Value                                                      |
| -------------------------- | ---------------------------------------------------------- |
| **Authoritative source**   | Frontend `evidenceList` (id, hash, observed_at)            |
| **Existing requirement**   | Identity, content hash, and timestamp are separate         |
| **Current implementation** | Canonical contract collapses them into one hash            |
| **Required action**        | Separate identity, content hash, and observation timestamp |

### Decision: Provider Provenance

| Field                      | Value                                                        |
| -------------------------- | ------------------------------------------------------------ |
| **Authoritative source**   | Existing `ProbeAIResult` (engine, via, model)                |
| **Existing requirement**   | Provider, transport, and model are three distinct dimensions |
| **Current implementation** | Canonical contract conflates provider and transport          |
| **Required action**        | Separate `provider`, `transport`, `model_id` fields          |

### Decision: Score Provenance

| Field                      | Value                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------ |
| **Authoritative source**   | Existing `ScoringResult` (overall_score, score_cap, score_cap_reason, hard_blockers) |
| **Existing requirement**   | Score provenance can be derived from existing values                                 |
| **Current implementation** | Canonical contract requires new fields that don't exist                              |
| **Required action**        | Derive `raw_score`, `capped`, `blocker_count` from existing runtime values           |

### Decision: Blockers

| Field                      | Value                                                           |
| -------------------------- | --------------------------------------------------------------- |
| **Authoritative source**   | Existing `hard_blockers: string[]`                              |
| **Existing requirement**   | Blocker count is a scoring intermediate                         |
| **Current implementation** | Canonical contract treats blocker_count as a canonical property |
| **Required action**        | Expose `blocker_count` derived from `hard_blockers.length`      |

### Decision: Citation/Mention

| Field                      | Value                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------ |
| **Authoritative source**   | None — not normatively defined                                                                         |
| **Existing requirement**   | None found                                                                                             |
| **Current implementation** | Booleans in ProbeAIResult                                                                              |
| **Required action**        | **DO NOT YET** convert booleans into methodology claims. Establish product/methodology decision first. |

### Decision: Public Reporting

| Field                      | Value                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Authoritative source**   | None — not normatively defined                                                                                      |
| **Existing requirement**   | None found                                                                                                          |
| **Current implementation** | Score-band-driven template copy                                                                                     |
| **Required action**        | Keep publication policy separate from evidence. Do not replace `publicReportLinks.ts` until methodology is defined. |

### Decision: Provider Coverage

| Field                      | Value                                                                        |
| -------------------------- | ---------------------------------------------------------------------------- |
| **Authoritative source**   | None — not defined                                                           |
| **Existing requirement**   | None found                                                                   |
| **Current implementation** | Not computed                                                                 |
| **Required action**        | **DO NOT YET** create `provider_coverage`. Define what coverage means first. |

### Decision: Build Architecture

| Field                      | Value                                                                             |
| -------------------------- | --------------------------------------------------------------------------------- |
| **Authoritative source**   | `shared/scripts/build.cjs`                                                        |
| **Existing requirement**   | Clean checkout must reproduce runtime artifacts                                   |
| **Current implementation** | Manual compilation and patching                                                   |
| **Required action**        | Fix build to reproduce artifacts deterministically. Follow existing architecture. |

---

## K. What Is Allowed to Implement

Based on the triangulation, the following canonical contract fields are **allowed** to be implemented because they have existing runtime sources:

| Field            | Runtime Source                         | Classification             |
| ---------------- | -------------------------------------- | -------------------------- |
| `provider_name`  | `ProbeAIResult.engine`                 | AGREEMENT                  |
| `model_id`       | `ProbeAIResult.model`                  | AGREEMENT                  |
| `query`          | `ProbeResult.query`                    | AGREEMENT                  |
| `timestamp`      | `ProbeResult.probed_at`                | AGREEMENT                  |
| `failure_reason` | `ProbeAIResult.absenceReason`          | AGREEMENT                  |
| `mentioned`      | `ProbeAIResult.mentioned`              | AGREEMENT                  |
| `cited`          | `ProbeAIResult.cited`                  | AGREEMENT                  |
| `cited_url`      | `ProbeWebResult.url`                   | AGREEMENT                  |
| `cited_passage`  | `ProbeAIResult.excerpt`                | AGREEMENT                  |
| `confidence`     | `ProbeAIResult.confidence`             | AGREEMENT                  |
| `final_score`    | `ScoringResult.overall_score`          | AGREEMENT                  |
| `cap_reason`     | `ScoringResult.score_cap_reason`       | AGREEMENT                  |
| `provider`       | `ProbeAIResult.engine`                 | AGREEMENT (separate field) |
| `transport`      | `ProbeAIResult.via`                    | AGREEMENT (separate field) |
| `raw_score`      | `uncappedScore` (local var)            | DERIVABLE                  |
| `capped`         | `score_cap !== null`                   | DERIVABLE                  |
| `blocker_count`  | `hard_blockers.length`                 | DERIVABLE                  |
| `status`         | Inferred from `rawResponse.length > 0` | DERIVABLE                  |

---

## L. What Is NOT Allowed to Implement

The following canonical contract fields are **NOT allowed** to be implemented without product/methodology decisions:

| Field                 | Reason                                     |
| --------------------- | ------------------------------------------ |
| `evidence_id`         | Identity semantics not established         |
| `raw_response_hash`   | Content-addressed identity not established |
| `claim_support`       | Claim concept not defined                  |
| `provider_coverage.*` | Coverage meaning not defined               |
| `public_report_gates` | Gate policy not established                |

---

## M. Implementation Sequence (When Approved)

If and only if the product/methodology decisions are made, the implementation sequence should be:

1. **Fix build architecture** — Ensure clean checkout reproduces artifacts
2. **Separate provider/transport** — Update canonical contract to preserve three dimensions
3. **Derive score provenance** — Create adapter that derives `raw_score`, `capped`, `blocker_count` from existing `ScoringResult`
4. **Derive status** — Create adapter that derives `status` from `rawResponse.length > 0`
5. **Preserve identity distinction** — Update canonical contract to separate identity, content hash, and observation timestamp
6. **DO NOT** implement `evidence_id`, `raw_response_hash`, `claim_support`, `provider_coverage`, `public_report_gates` until product decisions are made

---

## Conclusion

Phase 7 has established:

1. **18 canonical contract fields are allowed to be implemented** because they have existing runtime sources or can be derived from existing values.

2. **5 canonical contract fields are NOT allowed to be implemented** without product/methodology decisions:
   - `evidence_id`
   - `raw_response_hash`
   - `claim_support`
   - `provider_coverage.*`
   - `public_report_gates`

3. **The provider/transport conflation is a loss-of-information defect** that must be corrected.

4. **The score provenance can be derived** from existing `ScoringResult` without modifying the scoring engine.

5. **The build architecture must be fixed** to ensure clean checkout reproducibility.

6. **Citation and mention methodology must be established** before any public claim is made.

**No implementation changes are authorized.** The next phase should focus on:

1. Making the product/methodology decisions for the 5 blocked fields
2. Fixing the build architecture
3. Then implementing the 18 allowed fields

The biggest success of Phase 7 is not that it found fields to implement. It found **which fields we are actually allowed to implement without making up AiVIS methodology**.
