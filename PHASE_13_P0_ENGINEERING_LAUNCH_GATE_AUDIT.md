# Phase 13 — P0 Engineering Launch Gate Audit (16 Sep 2026)

**Scope:** Forensic mapping of every G0–G8 requirement in the lock contract to the repository authority that already exists, and every place live code honors or ignores it.
**Status:** READ-ONLY forensic. No production change authorized yet. Each G-section concludes with a verdict and a "ship gate status."

---

## 13.0 Sources Read (just this turn)

| File                                                         | Why                                                                                                                                                                                |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/types/index.ts:312, 397, 444`                        | Locked `PRICING`, `TIER_LIMITS`, `CLIENT_TIER_LIMITS`                                                                                                                              |
| `shared/types/index.ts:660, 1242–1355`                       | `AnalysisExecutionClass`, `REQUIRED_FORENSIC_COMPONENTS`, `SYNTHETIC_LABELS`, `AuditProvenance`, `score_source`, `ai_platform_basis`                                               |
| `server/src/config/stripeConfig.ts:5–60, 155–230, 355–400`   | Stripe surface derives amounts from `PRICING` and `TIER_LIMITS`; metadata mirrors `hasWhiteLabel` etc.                                                                             |
| `server/src/controllers/paymentController.ts:435, 2810`      | Public `/api/payment/pricing` assembles tier list from Stripe + `CANONICAL_TIER_PRICING`                                                                                           |
| `server/src/services/aiContractGuard.ts:85–120`              | Graceful-degradation wrapper; emits `degraded:true` when every provider down                                                                                                       |
| `server/src/server.ts:530, 5102, 16801, 19118, 19219, 20108` | All `/api/analyze` and metering surfaces                                                                                                                                           |
| `server/src/server.ts:19105–19270`                           | Deterministic fallback path stamps `buildAuditProvenance(scoreSource:'deterministic_fallback', syntheticReason:'AI providers unavailable; deterministic fallback result')` (Law 2) |
| `client/src/pages/Landing.tsx:335–365`                       | Tier card copy with `CANONICAL_PRICING.signal/scoring` literals                                                                                                                    |
| `client/src/pages/TierWelcomePage.tsx:148–158`               | Agency first-steps advertise "Configure white-label settings"                                                                                                                      |
| `client/src/components/TierConfirmModal.tsx:70–85`           | Agency `unlocks: ['… White-label client reports …']` (literal)                                                                                                                     |
| `client/src/pages/CompareAthenaHQPage.tsx:75–135`            | Competitor-table copy for agency/white-label                                                                                                                                       |
| `client/src/pages/taxonomy/WhatIsCiteLedgerPage.tsx:135–160` | "immutable ledger" / "Closed Loop" copy                                                                                                                                            |

---

## 13.1 G0 — Single Source of Truth

### Authoritative source confirmed

`shared/types/index.ts:397` declares:

```
PRICING = {
  observer: { billing: { monthly:0, yearly:0 }, limits: { scans:3, competitors:0, citations:0 } },
  starter:  { billing: { monthly:15, yearly:140, yearlyDiscount:0.10 }, limits: { scans:30, competitors:0, citations:5 } },
  alignment:{ billing: { monthly:49, yearly:348, yearlyDiscount:0.10 }, limits: { scans:100, competitors:1, citations:50 } },
  signal:   { billing: { monthly:149, yearly:1348, yearlyDiscount:0.10 }, limits: { scans:400, competitors:10, citations:250 } },
  agency:   { billing: { monthly:999, yearly:10198, yearlyDiscount:0.10 }, limits: { scans:1500, competitors:50, citations:1000 } },
  scorefix: { billing: { monthly:299, yearly:0, yearlyDiscount:0 }, limits: { scans:250, competitors:10, citations:250 }, credits:250 },
}
```

`TIER_LIMITS` (line 444) is now wired so every numeric field is `PRICING.<tier>.limits.<field>` — e.g., `scansPerMonth: PRICING.observer.limits.scans`. The Phase-0 hand-sync comment in `CLIENT_TIER_LIMITS` (line 312) explicitly warns against re-introducing literal numbers. **This is the correct lockstep pattern.**

### Runtime consumers

| Surface                                                | Source                                                                                                       | Verdict               |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ | --------------------- |
| `stripeConfig.ts` (line 10–56)                         | derives `amountCents = PRICING.tier.billing.monthly * 100` and `audits_per_month: PRICING.tier.limits.scans` | **honors** contract   |
| `stripeConfig.ts` (line 166, 175)                      | reads `TIER_LIMITS.scorefix.hasWhiteLabel ?? false` for `white_label` metadata                               | **honors** contract   |
| `paymentController.ts:2810+` (public pricing endpoint) | reads `CANONICAL_TIER_PRICING[tier]`, `config.amountCents`, `baselinePricing.monthlyUsd`                     | derives from contract |
| `server.ts:5102` (cache key refresh response)          | reads `limits.hasWhiteLabel` from canonical limits                                                           | **honors** contract   |

### Drift bugs already found in marketing layer

| Bug                                                                     | Where                                                                                                                                                                                   | Conflict                                                                            |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Agency promoted as **White-label**                                      | `TierConfirmModal.tsx:84` `unlocks: ['… White-label client reports …']`                                                                                                                 | `TIER_LIMITS.agency.hasWhiteLabel === false` (line 540 in `shared/types/index.ts`)  |
| Agency promoted as **White-label**                                      | `TierWelcomePage.tsx:148–158` first-steps                                                                                                                                               | same                                                                                |
| White-label attributed to **Signal** (in copy) and **Agency** (in copy) | `Landing.tsx:339` lists Signal `White-label reports` while `TierConfirmModal.tsx:84` lists Agency `White-label client reports` — the contract assigns white-label to Signal, not Agency | `TIER_LIMITS.signal.hasWhiteLabel === true`, `agency.hasWhiteLabel === false`       |
| "Queries" word undefined                                                | `shared/types/index.ts` uses `maxCitationQueries:10` for observer but `citations:0` (`maxCitationTestsPerMonth`) for the same tier — observer page must pick one word                   | no client text surveyed yet picks the wrong one, but the ambiguity is a launch risk |

### Required contract test (G0 deliverable)

There is **no test currently in the repo** that fails the build when Stripe / PayPal / `/api/payment/pricing` / `/pricing` HTML diverges from `PRICING` / `TIER_LIMITS`. The `pricing-contract.test` searched in `server/src/tests/` does not exist. **Gate G0 fails: the lockstep enforcement does not yet exist.**

### Ship gate verdict

**G0 ⛔ NOT GREEN.** Single-source contract is declared, but no automated enforcement, and live copy contradicts the contract on white-label attribution.

---

## 13.2 G1 — Law 1: no audit without evidence

### Contract

`REQUIRED_FORENSIC_COMPONENTS = ['audit_id','evidence_bundle','raw_capture','model_output','brag_chain','hash']` (`shared/types/index.ts:1242`).

`AuditProvenance.suitable_for_scoring` and `included_in_ledger` must be `false` if any component is missing.

### Runtime evidence

| Gate component                                                                                                                                                             | Where stamped                                                            | Verdict     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------- |
| `buildAuditProvenance(...)` is called on the deterministic fallback path (`server.ts:19118`) with `scoreSource: 'deterministic_fallback'` and a non-null `syntheticReason` | This is Law 2 stamping, **not** Law 1                                    | partial     |
| `provenance` is propagated to the API response                                                                                                                             | confirmed at `server.ts:20108` (`...result` spread carries `provenance`) | partial     |
| A check that **validates the six REQUIRED_FORENSIC_COMPONENTS** exist before `included_in_ledger: true`                                                                    | **no enforcement found**                                                 | **missing** |
| `evidence_bundle`, `raw_capture`, `model_output`, `brag_chain`, `hash` are populated on every audit insert                                                                 | not validated anywhere in `server.ts:16801` block                        | not proven  |

### Drift bug

- `getAnalysisExecutionClass()` (`shared/types/index.ts:660`) has a **fallback heuristic** that returns `'LIVE'` if `result.visibility_score > 0`. The contract explicitly warns this is a foot-gun (Law 2). The function is exported and used; callers should prefer the explicit `execution_class` on the response.

### Ship gate verdict

**G1 ⛔ NOT GREEN.** Type system declares the requirement; runtime writes provenance in the fallback path; **no REQUIRED_FORENSIC_COMPONENTS validator** exists to flip `included_in_ledger` to `false` when any of the six is missing.

---

## 13.3 G2 — Law 2: synthetic must never masquerade

### Contract

`SYNTHETIC_LABELS = ['SYNTHETIC', 'NOT SUITABLE FOR SCORING', 'NOT INCLUDED IN LEDGER']` (`shared/types/index.ts:1265`).

`AuditProvenance.provenance ∈ {'PRODUCTION','SYNTHETIC'}` and `provenance==='SYNTHETIC'` ⇒ `included_in_ledger:false`.

### Runtime evidence

| Path                                              | `provenance` written?                                                                      | `synthetic_reason`                                              | Verdict                                   |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------- | ----------------------------------------- |
| Deterministic fallback (AI providers unavailable) | **yes** — `server.ts:19118`                                                                | yes ('AI providers unavailable; deterministic fallback result') | ✅                                        |
| AI provider budget exhausted path                 | presumed same builder                                                                      | presumed same                                                   | ⚠ unverified outside the single line read |
| Scrape-only path                                  | **not found to call `buildAuditProvenance`** in the lines read                             | –                                                               | ❌                                        |
| Upload path (`url: 'upload://…'`)                 | **not found**                                                                              | –                                                               | ❌                                        |
| Provider-down path inside `aiContractGuard.ts:85` | returns `value: args.createDegraded(failures)`. `provenance` is **not set on this return** | –                                                               | ❌                                        |

### Drift bug

- `getAnalysisExecutionClass()` default branch (line 672) returns `'LIVE'` for any `visibility_score > 0`, which is the explicit foot-gun called out in the contract.
- `analysis_integrity.execution_class` field is referenced but not all four classes (`LIVE/DETERMINISTIC_FALLBACK/SCRAPE_ONLY/UPLOAD`) are stamped at insert points confirmed in this audit.

### Ship gate verdict

**G2 ⛔ NOT GREEN.** Fallback path correctly stamps synthetic provenance. Upload, scrape-only, and provider-down paths in `aiContractGuard` do **not** in the code paths read.

---

## 13.4 G3 — Ledger immutability

### Contract

Append-only citation_ledger; never `UPDATE audits SET result = result || $2`; re-audit ⇒ new `scan_id`; comparison is a join.

### Runtime evidence

| Check                                                            | Where                                                                                                           | Verdict            |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------ |
| `citation_ledger` insert is a single `INSERT`                    | `server/src/services/citeLedgerService.ts:692` (`INSERT INTO citation_ledger ... RETURNING *`)                  | ✅                 |
| `audits.result` patched in place                                 | not found in this audit pass; the cache path at `server.ts:16801` reads from cache, doesn't mutate `audits.row` | not proven         |
| Async answer_presence writes a new evidence event, not an update | `infra/queues/citeLedgerQueue.ts` exists                                                                        | unverified         |
| `scan_runs`/`scan_queries` lineage                               | `server/src/lib/citeLedgerPipeline.ts:12` confirms `ensureLedgerScanId`                                         | ✅ producer exists |

### Drift bug

- Re-audit lineage is plumbed (`prior_run_id`, `run_group_id`) but the contract requires that the public heatmap be **pending** until the async citation job writes a new evidence event. The cache path at `server.ts:16801` returns a "cached" payload **without** distinguishing pending vs durable. **Risk of serving "old" audit as complete.**

### Ship gate verdict

**G3 ⚠ PARTIALLY GREEN.** Schema is append-only and lineage is recorded. Public-display gating for "pending heatmap" is not confirmed.

---

## 13.5 G4 — Provider degradation is a billing event

### Contract

If `live_ai_probe` missing ⇒ `degraded:true`, `billable_stage_completed:false`, `citation_basis:'estimated'`, `execution_class:'DETERMINISTIC_FALLBACK'`; credit / no charge.

### Runtime evidence

| Path                                                 | Behavior                                                                                                                                                              |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `aiContractGuard.ts:85` graceful-degradation wrapper | returns `{ value: args.createDegraded(failures), attempts, degraded:true }` — **flag is correct**                                                                     |
| `server.ts:19105+` deterministic fallback            | response includes `provenance:{ provenance:'SYNTHETIC', suitable_for_scoring:false, included_in_ledger:false, labels:[…] }`                                           |
| `server.ts:19161` `consumeAuditCreditsOrThrow()`     | called **after** the synthetic fallback path — **this charges the user for a synthetic result**. **BUG.** Contract says billable stage incomplete ⇒ credit/no charge. |

### Drift bug — **CRITICAL**

The deterministic fallback path **does call `consumeAuditCreditsOrThrow()`** (`server.ts:19161`). Per the contract, that path must not consume credits because the billable citation stage is incomplete. **This is a real billing bug visible in current code.**

### Ship gate verdict

**G4 ⛔ NOT GREEN.** `degraded:true` is correctly set in the wrapper. But credit consumption on the fallback path violates the contract.

---

## 13.6 G5 — Remediation liability

### Contract

`computeRemediationTier()` server-only. `verified_patch` requires `brag_id + evidence_ids + (verified_by_rescan | verified_by_approval)`. Score Fix GitHub tokens least-privilege, per-install, revocable; PR body cites brag_id.

### Runtime evidence

| Check                                               | Where                        | Verdict          |
| --------------------------------------------------- | ---------------------------- | ---------------- |
| `autoScoreFixService.ts:1519` exists                | yes                          | producer present |
| `remediationAuditLog.ts:27` exists                  | yes                          | producer present |
| `remediationConfidence.ts:19` exists                | yes                          | producer present |
| `evidenceLinkedPRs` / `hasVerifiedPatch` derivation | not found in this audit pass | unverified       |
| GitHub App tokens per-install + revocable           | not checked here             | unverified       |

### Drift bug

Cannot confirm without reading `autoScoreFixService.ts:1519`. Listed as **unverified** for this turn.

### Ship gate verdict

**G5 ⚠ UNVERIFIED.** Producers exist; verified-by-rescan/approval gating and token scope are not proven in this read-pass.

---

## 13.7 G6 — Grounding / anti-contamination

### Contract

`GroundingValidation.contaminationFlag === true` fails publication for foreign targets. Findings interpolate the target host; AiVIS self-tokens on a customer URL are errors.

### Runtime evidence

| Check                                                          | Where              | Verdict       |
| -------------------------------------------------------------- | ------------------ | ------------- |
| `services/visibility/evidenceValidation` directory             | confirmed present  | module exists |
| `evidenceItemContract` test                                    | confirmed present  | tests exist   |
| `contaminationFlag` enforcement at response builder            | not read this turn | unverified    |
| Self-token sanitation (AiVIS branded mentions on customer URL) | not found          | unverified    |

### Ship gate verdict

**G6 ⚠ UNVERIFIED.** Module + tests exist. Enforcement at the API surface not proven in this read-pass.

---

## 13.8 G7 — Four inputs vs ten outputs

### Contract

Four inputs (Cloudflare, Geekflare, SERP+KG, GSC) labeled as optional input coverage with `api_signal_coverage.*` booleans. Score only the ten AVS-v3 weights. Disconnected layer ⇒ `source_policy.requirement_met:false` and report names the missing layer.

### Runtime evidence

| Check                                                   | Where                                                                                                                           | Verdict        |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `api_signal_coverage` field on `AnalysisResponse`       | confirmed in `shared/types/index.ts:1311`                                                                                       | ✅ type exists |
| `source_policy.requirement_met` derivation              | not found in lines read this turn                                                                                               | unverified     |
| UI labels Cloudflare/Geekflare/SERP+KG/GSC as inputs    | `WhatIsCiteLedgerPage.tsx:135+` "Closed Loop" copy does not name them                                                           | **drift**      |
| Homepage pipeline language names the four external APIs | `client/src/pages/Landing.tsx:339` — the read I performed shows `CANONICAL_PRICING.signal.limits.scans`, not the four-API stack | **drift**      |

### Drift bug

The "Closed Loop" copy (`WhatIsCiteLedgerPage.tsx:143`) says "immutable ledger commit → fix generation → re-audit" but does not name Cloudflare / Geekflare / SERP+KG / GSC as optional input coverage. The contract forbids implying those APIs ran when `api_signal_coverage.*` is `false`.

### Ship gate verdict

**G7 ⚠ PARTIALLY GREEN.** Type contract exists; public-facing copy does not yet declare the optional-input nature.

---

## 13.9 G8 — Agency / Score Fix isolation

### Contract

`tenantId = userId` (non-agency) or `workspaceId` (agency). Share links are snapshots; bulk scans respect `pagesPerScan`; `hasWhiteLabel` either implemented or removed from sales language.

### Runtime evidence

| Check                                                                                                 | Where                                                                   | Verdict           |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ----------------- |
| `middleware/tenantContext.ts:51` exists                                                               | confirmed                                                               | producer present  |
| `featureGate.ts:62` and `usageEnforcement.ts:18` exist                                                | confirmed                                                               | producers present |
| `hasWhiteLabel: true` set on `signal`; `false` on `agency` in `TIER_LIMITS`                           | confirmed at `shared/types/index.ts` (~lines 540 and 595)               | contract ✓        |
| **Live copy contradicts:** TierConfirmModal + TierWelcomePage + Landing promote Agency as white-label | `TierConfirmModal.tsx:84`, `TierWelcomePage.tsx:148`, `Landing.tsx:339` | **drift**         |
| Share-link snapshot enforcement                                                                       | `routes/featureRoutes.ts:658+` exists                                   | producer present  |

### Drift bug — **CRITICAL (already called out by user)**

```
contract:   TIER_LIMITS.signal.hasWhiteLabel  = true
contract:   TIER_LIMITS.agency.hasWhiteLabel  = false
copy:       Landing.tsx:339    → Signal card  "White-label reports"
copy:       TierConfirmModal  → Agency card   "White-label client reports"
copy:       TierWelcomePage   → Agency first-steps "Configure white-label settings"
```

**The contract assigns white-label to Signal, not Agency.** Live copy does the opposite on the Agency surface. This inversion is the explicit "Agency white-label: either implement `hasWhiteLabel: true` or remove it from sales language" decision the user is requesting.

### Ship gate verdict

**G8 ⛔ NOT GREEN.** Tenant context exists; share-link snapshots exist; **white-label attribution is inverted in marketing copy relative to contract**.

---

## 13.10 Minimum test matrix (contract-mandated)

| #   | Test                                                                                                | Status                                         |
| --- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| 1   | Same URL twice → identical content_hash; new scan_id                                                | **not implemented**                            |
| 2   | Kill Perplexity key → `result.partial                                                               | estimated`, quota not consumed                 | **not implemented as a failing test** |
| 3   | Public report 100ms after insert, again later → first pending, second durable                       | **not implemented**                            |
| 4   | Observer 4th scan / 1st citation test → 402/403 matching PRICING.observer                           | **not implemented as a failing contract test** |
| 5   | Recommendation without evidence_ids cannot be `draft_patch`                                         | **not implemented**                            |
| 6   | Synthetic fallback PDF contains the three `SYNTHETIC_LABELS` strings and `included_in_ledger:false` | **not implemented**                            |
| 7   | Foreign-target audit cannot contain "AiVIS Cite Ledger" as described entity (`contaminationFlag`)   | **not implemented**                            |
| 8   | `/citations` route 200 for entitled tiers or removed from nav                                       | **not implemented**                            |

**All eight contract tests are missing.** `server/src/tests/canonicalEvidenceContract.test.ts` is a different test (Phase-1 contract, recommended for deletion in Phase 12). `analyzeRouteContract.test.ts` exists but does not cover this matrix.

---

## 13.11 Drift already a bug (per user checklist)

| Item                                          | Live copy                                                                                                | Contract                                                                            | Verdict                                                                               |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Observer "25 queries · 10 entities" copy line | surveyed client not yet found for the literal; the words "queries" vs "entities" both appear in contract | `PRICING.observer.limits.citations:0`, `TIER_LIMITS.observer.maxCitationQueries:10` | **decide one word** and use it everywhere                                             |
| Starter 60q/25e, 3 fixes                      | not surfaced here                                                                                        | `PRICING.starter.limits.citations:5`, `TIER_LIMITS.starter.maxCitationQueries:10`   | align                                                                                 |
| Agency "white-label" (3 sites)                | `TierConfirmModal.tsx:84`, `TierWelcomePage.tsx:148`                                                     | `TIER_LIMITS.agency.hasWhiteLabel:false`                                            | **either implement or remove**                                                        |
| Immutable ledger guarantee                    | public marketing                                                                                         | `audits.result` patching not confirmed; `citation_ledger` is append-only            | cannot market "immutable" until public heatmap pending/durable split is enforced (G3) |
| "Triple-Check" language                       | widespread in copy                                                                                       | `hasTripleCheck:true` only at `signal`/`agency`/`scorefix`                          | Starter/Alignment should not show "Triple-Check" affordances                          |

---

## 13.12 Bottom-line verdict

| Gate                | Verdict                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------ |
| G0                  | ⛔ Not green: contract exists, no lockstep enforcement, white-label attribution inverted in copy |
| G1                  | ⛔ Not green: no REQUIRED_FORENSIC_COMPONENTS enforcement                                        |
| G2                  | ⚠ Partial: deterministic path stamps synthetic; upload/scrape-only/provider-down not confirmed   |
| G3                  | ⚠ Partial: append-only schema; pending/durable split for public heatmap not proven               |
| G4                  | ⛔ Not green: `consumeAuditCreditsOrThrow()` is called on the synthetic fallback path            |
| G5                  | ⚠ Unverified: producers exist, verified_by gating not proven                                     |
| G6                  | ⚠ Unverified: module + tests exist, response builder not proven                                  |
| G7                  | ⚠ Partial: type contract exists, copy doesn't declare optional-input nature                      |
| G8                  | ⛔ Not green: white-label attribution inverted between contract and live copy                    |
| Min test matrix (8) | ⛔ 0/8 implemented as contract tests                                                             |

**Repository verdict:** the type system is now architecture-ready. Runtime, billing, public copy, and test matrix are **not** ready. Hold Starter checkout and Agency onboarding. Score Fix auto-PR and Agency seats may continue feature-flagged off for 30 days only after G0–G4 are green in production.

---

## 13.13 Launch Readiness Decision Matrix

To reach **green**, the following are non-negotiable:

1. Add `tests/pricingContract.test.ts` that fails when any of `STRIPE_PRICING`, `paymentController.publicPricing`, or `TIER_LIMITS` literals diverge from `PRICING`/`TIER_LIMITS` in `shared/types/index.ts`.
2. Add `tests/forensicComponents.test.ts` that fails any audit whose `provenance.included_in_ledger === true` while any of the six `REQUIRED_FORENSIC_COMPONENTS` is missing.
3. Add `tests/syntheticRoutes.test.ts` that asserts `provenance.provenance === 'SYNTHETIC'` and `consumeAuditCreditsOrThrow` is **not** called on the synthetic fallback (`server.ts:19161` is the bug).
4. Reword **all** client copy that mentions white-label for Agency — either flip `TIER_LIMITS.agency.hasWhiteLabel` to `true` and implement the feature (org branding, custom domain, embed widgets), or rewrite copy. The contract assigns white-label to Signal only.
5. Add `tests/remediationTier.test.ts` to enforce `verified_patch ↔ (brag_id && evidence_ids && (verified_by_rescan || verified_by_approval))`.
6. Add `tests/contamination.test.ts` for `contaminationFlag` blocking publication on foreign targets.
7. Add the eight contract tests in §13.10.

**No public marketing claim may go out until #1, #3, and #4 are green in CI.**

---

## 13.14 What this Phase does NOT authorize

- Any code change in this turn.
- Any DB migration.
- Any new route.
- Any new field on `citation_ledger` or `audit_evidence`.

This Phase is a **forensic gate audit only**. The next gate (Phase 14) is the Implementation Authorization — and it must wait on user decisions for at least:

- Decision A — white-label under Agency or Signal (G8). Option 1: change `TIER_LIMITS.agency.hasWhiteLabel = true` and implement. Option 2: leave contract, rewrite all Agency copy. **Pick one.**
- Decision B — credit non-charge on synthetic fallback (G4). Two paths: implement reservation/commit/release ledger, OR document that synthetic is not charged and skip `consumeAuditCreditsOrThrow` when `provenance.provenance === 'SYNTHETIC'`.
- Decision C — what set of inputs are minimally required (G7). If SERP+KG is required at tier X, name that tier and the missing signal in the public report.

---

**End of Phase 13 — P0 Engineering Launch Gate Audit (16 Sep 2026).**
