# Phase 5 — Evidence & Methodology Specification Gate

## Executive Summary

This document searches the entire repository for existing definitions of evidence, citation, mention, presence, visibility, score, cap, blocker, provider, transport, observation, provenance, public report, and citation readiness. Every discovered rule is classified as **Normative**, **Implemented**, **Derived**, **Observed**, **Inferred**, or **Unknown**.

**Key finding:** The repository contains normative specifications for telemetry, sampling, and audit coverage disclosure, but **no normative specification exists for evidence identity, provider/transport semantics, score provenance, or public-report gate policy**. These are all **Inferred** or **Unknown**.

---

## Classification Taxonomy

| Classification  | Meaning                                                       |
| --------------- | ------------------------------------------------------------- |
| **Normative**   | Explicit product/methodology requirement documented in a spec |
| **Implemented** | Existing runtime behavior in code                             |
| **Derived**     | Mathematically derived from documented inputs                 |
| **Observed**    | What the current system actually does (verified by execution) |
| **Inferred**    | Reasonable interpretation, not authoritative                  |
| **Unknown**     | No reliable source found                                      |

---

## Section 1 — Evidence

### 1.1 Evidence Identity

| Source                                                  | Statement                                                                                   | Classification  |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------- |
| `shared/canonicalEvidence.ts`                           | `evidence_id` is a "deterministic hash" of provider + model_id + query + timestamp + status | **Inferred**    |
| `shared/canonicalEvidence.ts`                           | Timestamp is included in the hash                                                           | **Inferred**    |
| `docs/workspace-user/audit-coverage-disclosure-spec.md` | Defines coverage disclosure, not evidence identity                                          | N/A             |
| `docs/runtime/telemetry-schema-contract.md`             | Defines telemetry envelope, not evidence identity                                           | N/A             |
| `server/src/services/existenceProbe.ts`                 | `ProbeResult.probed_at` is a timestamp field                                                | **Implemented** |
| `server/src/services/auditPersistenceService.ts`        | Persists `result` JSONB, no evidence_id field                                               | **Observed**    |

**Finding:** No normative specification exists for evidence identity. The current implementation includes timestamp in the hash, which may or may not be correct depending on the intended evidence lifecycle.

### 1.2 Evidence Lifecycle

| Source     | Statement                                                                                 | Classification |
| ---------- | ----------------------------------------------------------------------------------------- | -------------- |
| None found | No specification of evidence lifecycle (creation, observation, deduplication, expiration) | **Unknown**    |

**Finding:** The repository does not define what an "evidence record" represents in terms of lifecycle. Is it:

- A unique observation (timestamp matters)?
- A stable identity (timestamp does not matter)?
- A deduplication key (timestamp matters for uniqueness)?

This must be established before modifying the evidence ID function.

### 1.3 Evidence Status

| Source                                  | Statement                                                               | Classification  |
| --------------------------------------- | ----------------------------------------------------------------------- | --------------- |
| `shared/canonicalEvidence.ts`           | `status: 'success' \| 'failed' \| 'not_checked' \| 'timeout'`           | **Inferred**    |
| `server/src/services/existenceProbe.ts` | `probeAIFallback()` returns `mentioned: false, cited: false` on failure | **Implemented** |
| `server/src/services/existenceProbe.ts` | No explicit status field; failure is inferred from empty `rawResponse`  | **Observed**    |

**Finding:** The canonical contract introduces an explicit `status` field, but the existing implementation does not produce one. The distinction between `success + mentioned:false` and `failed` is not preserved in the current code.

---

## Section 2 — Citation

### 2.1 Citation Definition

| Source                                  | Statement                                                                   | Classification  |
| --------------------------------------- | --------------------------------------------------------------------------- | --------------- |
| `server/src/services/existenceProbe.ts` | `cited: boolean` — whether the entity was cited with URL                    | **Implemented** |
| `server/src/services/existenceProbe.ts` | `cited = mentioned && position !== null && position <= 3` (for web results) | **Implemented** |
| `server/src/services/existenceProbe.ts` | For AI results, `cited` is set by the analysis prompt                       | **Implemented** |

**Finding:** Citation is defined as "mentioned with a URL" or "mentioned in a top-3 web position". No normative specification exists for what constitutes a citation.

### 2.2 Citation Evidence

| Source                                  | Statement                                        | Classification  |
| --------------------------------------- | ------------------------------------------------ | --------------- |
| `server/src/services/existenceProbe.ts` | `ProbeAIResult.excerpt` stores the cited passage | **Implemented** |
| `server/src/services/existenceProbe.ts` | `ProbeWebResult.url` stores the cited URL        | **Implemented** |
| `shared/canonicalEvidence.ts`           | `cited_url` and `cited_passage` fields           | **Inferred**    |

**Finding:** Citation evidence (URL + passage) is captured in the existing implementation but not exposed through the canonical contract's persistence path.

---

## Section 3 — Mention

### 3.1 Mention Definition

| Source                                  | Statement                                                         | Classification  |
| --------------------------------------- | ----------------------------------------------------------------- | --------------- |
| `server/src/services/existenceProbe.ts` | `mentioned: boolean` — whether the entity appears in the response | **Implemented** |
| `server/src/services/existenceProbe.ts` | For web: `presence.found`                                         | **Implemented** |
| `server/src/services/existenceProbe.ts` | For AI: determined by analysis prompt or heuristic                | **Implemented** |

**Finding:** Mention is defined as "the entity appears in the response". No normative specification exists for what constitutes a mention (exact match vs. fuzzy match vs. semantic match).

---

## Section 4 — Presence

### 4.1 Presence Definition

| Source                                         | Statement                                                                  | Classification  |
| ---------------------------------------------- | -------------------------------------------------------------------------- | --------------- |
| `server/src/services/answerPresenceService.ts` | `presence_layer: 'web_own' \| 'thirdparty' \| 'model'`                     | **Implemented** |
| `server/src/services/answerPresenceService.ts` | `model_presence_score` = percentage of AI probes that mentioned the entity | **Implemented** |
| `server/src/config/runtimeModelProfile.ts`     | `presence: 'perplexity/sonar'`                                             | **Implemented** |

**Finding:** Presence is defined across three layers (web_own, thirdparty, model). The `presence` model in `RUNTIME_MODEL_PROFILE` is NOT used by the actual probe chain (`PROBE_PROVIDERS` in `existenceProbe.ts` is the actual source).

---

## Section 5 — Visibility

### 5.1 Visibility Score

| Source                                              | Statement                                                                           | Classification  |
| --------------------------------------------------- | ----------------------------------------------------------------------------------- | --------------- |
| `server/src/services/scoringEngine.ts`              | `overall: number` — composite score 0-100                                           | **Implemented** |
| `server/src/services/scoringEngine.ts`              | Hard-blocker caps: 1 blocker → 79, 3+ blockers → 59                                 | **Implemented** |
| `docs/workspace-user/platform-capability-matrix.md` | "Returns structured audit payload with score, findings, and evidence metadata"      | **Normative**   |
| `server/src/controllers/assistantController.ts`     | "Hard-blocker caps: 1 blocker → composite capped at 79; 3+ blockers → capped at 59" | **Implemented** |

**Finding:** The 79 cap is **both Normative (documented) and Implemented (in code)**. The cap is applied in `scoringEngine.ts`, not `assistantController.ts` as previously reported.

### 5.2 Visibility Status

| Source                                     | Statement                                                                        | Classification  |
| ------------------------------------------ | -------------------------------------------------------------------------------- | --------------- |
| `server/src/utils/forensicPipeline.ts`     | `determineVisibilityStatus(overallScore)`                                        | **Implemented** |
| `server/src/services/publicReportLinks.ts` | `scoreBand(score)` returns 'exceptional' \| 'strong' \| 'partial' \| 'invisible' | **Implemented** |

**Finding:** Two separate visibility status functions exist. The canonical contract should reconcile these.

---

## Section 6 — Score

### 6.1 Score Calculation

| Source                                 | Statement                                                              | Classification  |
| -------------------------------------- | ---------------------------------------------------------------------- | --------------- |
| `server/src/services/scoringEngine.ts` | `calculateScores()` — confidence-weighted mean of factor status scores | **Implemented** |
| `server/src/services/scoringEngine.ts` | Category scores → composite score (weighted sum)                       | **Derived**     |
| `server/src/services/scoringEngine.ts` | Hard-blocker caps applied to composite                                 | **Implemented** |

**Finding:** Score calculation is deterministic and documented in code. No normative specification exists for the exact formula.

### 6.2 Score Provenance

| Source                                 | Statement                                                           | Classification |
| -------------------------------------- | ------------------------------------------------------------------- | -------------- |
| `shared/canonicalEvidence.ts`          | `raw_score`, `final_score`, `capped`, `cap_reason`, `blocker_count` | **Inferred**   |
| `server/src/services/scoringEngine.ts` | Does NOT expose `raw_score` or cap metadata                         | **Observed**   |

**Finding:** The canonical contract requires score provenance fields that the scoring engine does not produce. This is a **new semantic** that doesn't currently exist.

---

## Section 7 — Cap

### 7.1 Cap Definition

| Source                                          | Statement                                                                           | Classification  |
| ----------------------------------------------- | ----------------------------------------------------------------------------------- | --------------- |
| `server/src/services/scoringEngine.ts`          | `HARD_BLOCKER_ONE_CAP = 79`                                                         | **Implemented** |
| `server/src/services/scoringEngine.ts`          | `HARD_BLOCKER_THREE_CAP = 59`                                                       | **Implemented** |
| `server/src/controllers/assistantController.ts` | "Hard-blocker caps: 1 blocker → composite capped at 79; 3+ blockers → capped at 59" | **Normative**   |

**Finding:** Cap values are **both Normative and Implemented**. The cap is applied in `scoringEngine.ts`.

### 7.2 Cap Metadata

| Source                                 | Statement                                                         | Classification |
| -------------------------------------- | ----------------------------------------------------------------- | -------------- |
| `shared/canonicalEvidence.ts`          | `capped: boolean`, `cap_reason: 'hard_blocker' \| 'none' \| null` | **Inferred**   |
| `server/src/services/scoringEngine.ts` | Does NOT expose cap metadata                                      | **Observed**   |

**Finding:** Cap metadata is not exposed by the scoring engine. The canonical contract requires this metadata.

---

## Section 8 — Blocker

### 8.1 Blocker Definition

| Source                                 | Statement                                           | Classification  |
| -------------------------------------- | --------------------------------------------------- | --------------- |
| `server/src/services/scoringEngine.ts` | `entity_integrity = 0` is treated as 1 hard blocker | **Implemented** |
| `server/src/services/scoringEngine.ts` | Blocker count determines cap (1 → 79, 3+ → 59)      | **Implemented** |

**Finding:** Blocker definition is partially implemented. The exact criteria for what constitutes a blocker are not fully documented.

### 8.2 Blocker Count

| Source                                 | Statement                     | Classification |
| -------------------------------------- | ----------------------------- | -------------- |
| `shared/canonicalEvidence.ts`          | `blocker_count: number`       | **Inferred**   |
| `server/src/services/scoringEngine.ts` | Does NOT expose blocker count | **Observed**   |

**Finding:** Blocker count is not exposed by the scoring engine.

---

## Section 9 — Provider

### 9.1 Provider Configuration

| Source                                     | Statement                                                                            | Classification  |
| ------------------------------------------ | ------------------------------------------------------------------------------------ | --------------- |
| `server/src/config/runtimeModelProfile.ts` | `RUNTIME_MODEL_PROFILE` defines presence, reasoning, extraction, ranking, simulation | **Implemented** |
| `server/src/services/existenceProbe.ts`    | `PROBE_PROVIDERS` defines chatgpt, claude, google_ai, perplexity, xai, glm           | **Implemented** |
| `server/src/services/existenceProbe.ts`    | `PROBE_PROVIDERS` is the actual source of truth for probe execution                  | **Observed**    |
| `server/src/config/runtimeModelProfile.ts` | `RUNTIME_MODEL_PROFILE` is logged at startup but NOT consumed by probes              | **Observed**    |

**Finding:** Two independent provider configuration sources exist. `PROBE_PROVIDERS` is the actual source of truth. `RUNTIME_MODEL_PROFILE` is decorative.

### 9.2 Provider Identity

| Source                                  | Statement                                                                             | Classification  |
| --------------------------------------- | ------------------------------------------------------------------------------------- | --------------- |
| `server/src/services/existenceProbe.ts` | `engineLabel: 'chatgpt' \| 'claude' \| 'google_ai' \| 'perplexity' \| 'xai' \| 'glm'` | **Implemented** |
| `shared/canonicalEvidence.ts`           | `provider: CanonicalProviderTransport` conflates provider and transport               | **Inferred**    |

**Finding:** Provider identity is defined in `existenceProbe.ts`. The canonical contract conflates provider and transport.

---

## Section 10 — Transport

### 10.1 Transport Definition

| Source                                  | Statement                                                          | Classification  |
| --------------------------------------- | ------------------------------------------------------------------ | --------------- |
| `server/src/services/existenceProbe.ts` | `via?: 'direct' \| 'openrouter'`                                   | **Implemented** |
| `server/src/services/existenceProbe.ts` | Direct call when `directKeyEnv` is set and key is present          | **Implemented** |
| `server/src/services/existenceProbe.ts` | OpenRouter fallback when direct key is absent or direct call fails | **Implemented** |
| `server/src/services/existenceProbe.ts` | Perplexity, xai, glm have `directKeyEnv: null` — never direct      | **Implemented** |

**Finding:** Transport is defined as `direct` or `openrouter`. The canonical contract conflates this with provider.

### 10.2 Transport Exposure

| Source                                  | Statement                              | Classification  |
| --------------------------------------- | -------------------------------------- | --------------- |
| `server/src/services/existenceProbe.ts` | `ProbeAIResult.via` records transport  | **Implemented** |
| `server/src/services/auditFormatter.ts` | Does NOT include `via` in API response | **Observed**    |

**Finding:** Transport is recorded but not surfaced to the API.

---

## Section 11 — Observation

### 11.1 Observation Definition

| Source     | Statement                                            | Classification |
| ---------- | ---------------------------------------------------- | -------------- |
| None found | No specification of observation vs evidence identity | **Unknown**    |

**Finding:** The repository does not distinguish between "evidence identity" and "observation instance". This must be established before modifying the evidence ID function.

---

## Section 12 — Provenance

### 12.1 Provenance Definition

| Source                                  | Statement                                           | Classification |
| --------------------------------------- | --------------------------------------------------- | -------------- |
| `shared/canonicalEvidence.ts`           | `raw_response_hash` — SHA-256 of raw response       | **Inferred**   |
| `server/src/services/existenceProbe.ts` | `rawResponse` is stored in memory but not persisted | **Observed**   |

**Finding:** Provenance (raw response hash) is not currently produced. The canonical contract introduces this as a new field.

---

## Section 13 — Public Report

### 13.1 Public Report Claims

| Source                                     | Statement                                                                     | Classification  |
| ------------------------------------------ | ----------------------------------------------------------------------------- | --------------- |
| `server/src/services/publicReportLinks.ts` | "cited across major AI engines" — emitted based on score band                 | **Implemented** |
| `server/src/services/publicReportLinks.ts` | "strongest on {model}" — uses `data.topModel`                                 | **Implemented** |
| `server/src/services/publicReportLinks.ts` | "A few structural gaps remain" — hardcoded string                             | **Implemented** |
| `shared/canonicalEvidence.ts`              | `public_report_gates` with `minimum_evidence_count` and `required_conditions` | **Inferred**    |

**Finding:** Public report claims are currently score-band-driven template copy. No normative specification exists for what claims are allowed or what evidence is required.

### 13.2 Gate Policy

| Source                        | Statement                                                                                    | Classification |
| ----------------------------- | -------------------------------------------------------------------------------------------- | -------------- |
| `shared/canonicalEvidence.ts` | `minimum_evidence_count: 2`, `required_conditions: ['mentioned === true', 'cited === true']` | **Inferred**   |
| None found                    | No normative specification of gate thresholds                                                | **Unknown**    |

**Finding:** Gate policy thresholds are **Inferred** — not established as canonical business logic.

---

## Section 14 — Citation Readiness

### 14.1 Citation Readiness Definition

| Source                                                  | Statement                                                                      | Classification  |
| ------------------------------------------------------- | ------------------------------------------------------------------------------ | --------------- |
| `docs/workspace-user/audit-coverage-disclosure-spec.md` | Defines coverage disclosure (URLs discovered vs pages audited)                 | **Normative**   |
| `docs/workspace-user/platform-capability-matrix.md`     | "Returns structured audit payload with score, findings, and evidence metadata" | **Normative**   |
| `server/src/services/scoringEngine.ts`                  | Citation readiness is measured by composite score                              | **Implemented** |

**Finding:** Citation readiness is defined as a composite score with coverage disclosure. The normative specs focus on coverage, not on evidence identity or gate policy.

---

## Section 15 — Build Architecture

### 15.1 Shared Package Build

| Source                        | Statement                                                        | Classification  |
| ----------------------------- | ---------------------------------------------------------------- | --------------- |
| `shared/scripts/build.cjs`    | Compiles `.ts` files in `shared/src/` to `.js`                   | **Implemented** |
| `shared/scripts/build.cjs`    | Copies root-level `.js` files to `dist/`                         | **Implemented** |
| `shared/scripts/build.cjs`    | Does NOT compile root-level `.ts` files                          | **Observed**    |
| `shared/canonicalEvidence.ts` | Located at root level, not in `shared/src/`                      | **Observed**    |
| `shared/canonicalEvidence.js` | Manually compiled via `tsc`                                      | **Observed**    |
| `shared/dist/index.js`        | Manually patched to add `export * from "./canonicalEvidence.js"` | **Observed**    |

**Finding:** The build architecture is fragile. The canonical contract depends on manually-compiled artifacts that the build system does not reproduce.

---

## Section 16 — Configuration Drift

### 16.1 Provider Configuration Drift

| Source                                     | Statement                                                | Classification  |
| ------------------------------------------ | -------------------------------------------------------- | --------------- |
| `server/src/config/runtimeModelProfile.ts` | `presence: 'perplexity/sonar'`                           | **Implemented** |
| `server/src/services/existenceProbe.ts`    | `perplexity: { modelId: 'perplexity/sonar', ... }`       | **Implemented** |
| `server/src/config/runtimeModelProfile.ts` | `extraction: 'google/gemini-2.5-flash-lite'`             | **Implemented** |
| `server/src/services/existenceProbe.ts`    | `google_ai: { modelId: 'google/gemini-2.5-flash', ... }` | **Implemented** |

**Finding:** Configuration drift exists between `RUNTIME_MODEL_PROFILE` and `PROBE_PROVIDERS`. The extraction model differs (`gemini-2.5-flash-lite` vs `gemini-2.5-flash`).

---

## PHASE 5 DECISION MATRIX

### Decision: Evidence Identity

| Field                      | Value                                                                                                                                     |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **Authoritative source**   | None found                                                                                                                                |
| **Existing requirement**   | No normative specification exists                                                                                                         |
| **Current implementation** | `generateCanonicalEvidenceId()` includes timestamp in hash                                                                                |
| **Required action**        | Establish evidence lifecycle specification before modifying the function. Determine whether timestamp belongs on identity or observation. |

### Decision: Provider/Transport

| Field                      | Value                                                                                              |
| -------------------------- | -------------------------------------------------------------------------------------------------- |
| **Authoritative source**   | `server/src/services/existenceProbe.ts`                                                            |
| **Existing requirement**   | `engineLabel` and `via` are separate fields in `ProbeAIResult`                                     |
| **Current implementation** | Canonical contract conflates provider and transport in single field                                |
| **Required action**        | Separate `provider` and `transport` fields in canonical contract to match existing implementation. |

### Decision: Score Provenance

| Field                      | Value                                                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Authoritative source**   | `server/src/services/scoringEngine.ts`                                                                            |
| **Existing requirement**   | Hard-blocker caps documented in `assistantController.ts`                                                          |
| **Current implementation** | Scoring engine does NOT expose `raw_score`, `capped`, `cap_reason`, `blocker_count`                               |
| **Required action**        | Modify scoring engine to expose cap metadata, OR create a wrapper that computes provenance from existing outputs. |

### Decision: Public Report Gates

| Field                      | Value                                                                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Authoritative source**   | None found                                                                                                                                                                                        |
| **Existing requirement**   | No normative specification exists                                                                                                                                                                 |
| **Current implementation** | `publicReportLinks.ts` uses score-band-driven template copy                                                                                                                                       |
| **Required action**        | Establish gate policy as explicit product/methodology decision. Do NOT silently convert inferred thresholds into production truth. Until established, represent gates as `status: not_evaluated`. |

### Decision: Build Architecture

| Field                      | Value                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Authoritative source**   | `shared/scripts/build.cjs`                                                                                          |
| **Existing requirement**   | Build system must reproduce runtime artifacts                                                                       |
| **Current implementation** | `canonicalEvidence.ts` is at root level, manually compiled                                                          |
| **Required action**        | Move `canonicalEvidence.ts` to `shared/src/` so the build script picks it up. Remove manually-compiled `.js` files. |

---

## Summary of Findings

### Normative Specifications Found

| Document                                                | Topic               |
| ------------------------------------------------------- | ------------------- |
| `docs/workspace-user/audit-coverage-disclosure-spec.md` | Coverage disclosure |
| `docs/workspace-user/platform-capability-matrix.md`     | Capability surfaces |
| `docs/runtime/telemetry-schema-contract.md`             | Telemetry envelope  |
| `docs/runtime/deterministic-sampling-spec.md`           | Sampling strategy   |
| `server/src/controllers/assistantController.ts`         | Hard-blocker caps   |

### Normative Specifications NOT Found

| Topic                        | Status                                                    |
| ---------------------------- | --------------------------------------------------------- |
| Evidence identity semantics  | **Unknown**                                               |
| Evidence lifecycle           | **Unknown**                                               |
| Provider/transport semantics | **Unknown** (implemented but not normative)               |
| Score provenance             | **Unknown**                                               |
| Public report gate policy    | **Unknown**                                               |
| Citation definition          | **Unknown** (implemented but not normative)               |
| Mention definition           | **Unknown** (implemented but not normative)               |
| Blocker definition           | **Partially known** (entity_integrity = 0 is one blocker) |

### Inferred Decisions Requiring Approval

1. **Evidence identity inputs** — Which fields constitute identity?
2. **Timestamp in evidence ID** — Belongs on identity or observation?
3. **Provider/transport separation** — Separate fields or combined?
4. **Score provenance location** — Modify scoring engine or create wrapper?
5. **Gate policy thresholds** — What are the canonical thresholds?
6. **Build architecture** — Where should `canonicalEvidence.ts` live?

---

## Conclusion

Phase 5 has established that:

1. **The repository contains normative specifications for telemetry, sampling, and coverage disclosure, but NOT for evidence identity, provider/transport, score provenance, or public-report gate policy.**

2. **The canonical contract introduces 11 new semantic fields that don't currently exist in production.** These are not merely "missing mappings" — they represent new semantics.

3. **The 79 cap is both Normative and Implemented.** The cap is applied in `scoringEngine.ts`, not `assistantController.ts`.

4. **Configuration drift exists** between `RUNTIME_MODEL_PROFILE` and `PROBE_PROVIDERS`.

5. **The build architecture is fragile** — depends on manually-compiled artifacts.

**No implementation changes should be made until the decisions in the Decision Matrix are resolved.** The next phase should focus on:

1. Establishing evidence lifecycle specification
2. Separating provider/transport fields
3. Exposing score provenance from the scoring engine
4. Establishing gate policy as explicit product decision
5. Fixing build architecture

The foundation is in place, but the integration requires explicit decisions before wiring.
