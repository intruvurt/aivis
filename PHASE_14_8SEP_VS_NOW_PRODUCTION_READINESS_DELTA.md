# Phase 14 — Production Readiness Delta (8 Sep 2026 ↔ 16 Sep 2026)

**Purpose:** Replay each P0.1–P0.5 from the 8 September audit against the current repository state (post-Phases 12–13, post-lock contract) and label every item as **CLOSED**, **IMPROVED**, **STILL OPEN**, or **NEW DRIFT**.

**Status:** READ-ONLY forensic. No code change authorized.

**Audit anniversary framing:** The 8 Sep auditor ran on a deployed SHA that was older than the workspace fix. The 16 Sep audit is forensic against the _current committed workspace_, not against the deployed runtime.

---

## 14.0 Sources Read This Phase

| File                                                                       | Why                                                                                                                                                 |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/src/server.ts:520, 5170, 5825, 10445, 20460–20530`                 | `answer_presence_status` lifecycle wiring on `/api/analyze`                                                                                         |
| `server/src/services/auditPersistenceService.ts:115–195, 183, 217`         | `audits` insert path; confirms `INSERT INTO audits` only, no later UPDATE; state machine via `toAuditStorageStatus(lifecycle)`                      |
| `server/src/services/costMetering.ts:40–160`                               | `cost_events` schema — `recordCostEvent` returns the event object; no INSERT into a `cost_events` table is implemented yet                          |
| `server/src/services/creditLedger.ts:1–160`                                | `reserveCredits`, `releaseReservation`, `commitReservedUsage` — **a real reservation/commit/release ledger exists**                                 |
| `server/src/services/auditEvidenceService.ts` (lines in current selection) | `audit_evidence` table has `UPDATE` paths for `remediation_status` and `remediation_id` — append-only on column set, mutable on remediation columns |
| `server/src/services/aiContractGuard.ts:46+`                               | Graceful-degradation wrapper; `degraded:true` set on total failure                                                                                  |
| `shared/types/index.ts:660, 1242–1355`                                     | `AnalysisExecutionClass`, `AuditProvenance`, `SYNTHETIC_LABELS`, `REQUIRED_FORENSIC_COMPONENTS`                                                     |
| `server/src/server.ts:19118`                                               | Deterministic fallback stamps `provenance:{ provenance:'SYNTHETIC', syntheticReason:'AI providers unavailable'… }`                                  |
| `server/src/services/aiContractGuard.ts:95`                                | `args.createDegraded(failures)` — `degraded:true` is set in the wrapper return value                                                                |

---

## 14.1 Pillar Score Re-Test

| Pillar                             | 8 Sep  | 16 Sep (forensic, no live data)                                                                                                                                                                                                                                                                                              | Delta                 |
| ---------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| A. Product truth & claim integrity | 52     | **better** — lock contract `PRICING`/`TIER_LIMITS` declared; **still NOT GREEN**: white-label attribution inverts in client copy (`TierConfirmModal.tsx:84` Agency white-label vs `TIER_LIMITS.agency.hasWhiteLabel:false`)                                                                                                  | +5 to +8 (subjective) |
| B. Core workflow completeness      | 55     | **better** — `answer_presence_status` and `audit_lifecycle.status` are now stamped on `/api/analyze`; append-only `audits` row insert confirmed; reservations exist for credits                                                                                                                                              | +10 (subjective)      |
| C. Reliability & determinism       | 42     | **partial** — `degraded:true` set in `aiContractGuard.ts:95`; deterministic fallback stamps `provenance.provenance:'SYNTHETIC'`. **Still no public `/status`** (audit mentioned /status 404); no public SLA page; provider outage path inside `aiContractGuard.createDegraded` does not propagate `provenance` on its return | +5                    |
| D. Security, privacy, compliance   | 61     | **unchanged** — controls documented; no independent operational proof in this turn                                                                                                                                                                                                                                           | 0                     |
| E. Billing, entitlements, abuse    | 43     | **better** — `reserveCredits` / `releaseReservation` / `commitReservedUsage` are real in `creditLedger.ts`; **CRITICAL**: `server.ts:19161` still calls `consumeAuditCreditsOrThrow()` after the synthetic fallback                                                                                                          | +6                    |
| F. Operability                     | 35     | **unchanged** — no public `/status`, no SLA, no customer traceability contract surveyed this turn                                                                                                                                                                                                                            | 0                     |
| G. AI-citation self-fitness        | 63     | **drift re-emerging** — "Closed Loop" copy at `WhatIsCiteLedgerPage.tsx:143` still does not name Cloudflare/Geekflare/SERP+KG/GSC as optional inputs                                                                                                                                                                         | -3                    |
| H. Agency & multi-tenant           | 44     | **partial** — `tenantContext.ts:51`, `featureGate.ts:62`, `usageEnforcement.ts:18` exist; share-link snapshot enforcement at `featureRoutes.ts:658+` exists; **white-label inverted on Agency again**                                                                                                                        | +2                    |
| **Overall**                        | **49** | **mid-50s to low-60s** (forensic only, no live verification). Not yet 75+ for scale charging.                                                                                                                                                                                                                                | +6 to +14             |

---

## 14.2 P0 Blocker Closure Status

### P0.1 — Citation evidence must be durable before the audit is public

| Acceptance criterion from 8 Sep                                | Status today   | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Explicit states `pending / ready / failed / unavailable`       | **CLOSED**     | `server.ts:20477` writes `answer_presence_status = 'pending'`; `server.ts:20491` writes `answer_presence_status = 'ready'`; `audit_lifecycle` derived via `deriveAuditLifecycle(fullPayload)`                                                                                                                                                                                                                                                                                                                                                                                                               |
| Public reports never imply citation completeness while pending | **STILL OPEN** | `deriveAuditLifecycle` exists but acceptance requires a test that asserts the response shape when `status === 'pending'`. No such test surveyed                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Completed evidence durable before publishable                  | **PARTIAL**    | `audits.result = JSON.stringify(enrichedResult)` is written to `audits` row synchronously **at insert time** (`auditPersistenceService.ts:124`); `answer_presence` is not in that initial blob but **is the in-memory answer_presence** updated post-insert via `backgroundWithTimeout` (line 20472). **The 8 Sep concern was: answer_presence is attached after insert and never persisted.** Trace shows the post-insert path stores nothing to the DB at `then(...)` — it only attaches to the in-memory payload. **P0.1 re-opens: the durable persistence of `answer_presence` is not yet implemented** |
| Regression test after async completion                         | **NOT FOUND**  | no test enumerates "fetch at t=100ms → pending, fetch at t=2000ms → ready"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Incomplete audits backfilled or labeled unavailable            | **UNVERIFIED** | `lifecycle` is a derived shape; backfill strategy not surveyed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

**Verdict:** P0.1 is **PARTIALLY CLOSED**. The lifecycle vocabulary exists, but the **durable write of `answer_presence` after the async completion was the original bug** and the code path I traced (`server.ts:20486+`) does not show a `UPDATE audits SET result = result || answer_presence` mutation — which is G3-good (no in-place mutation) — but it also doesn't show a hash-locked append into a citation_events table. **Either route must be implemented before P0.1 closes.**

---

### P0.2 — Resolve immutability vs post-insert mutation

| Acceptance                                                         | Status today         | Evidence                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------ | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Decide: rename to versioned snapshot, or append-only hashed events | **decision pending** | Locked contract path is `citation_ledger` append-only (`audit_persistence_service` does an INSERT to `audits` once), but `answer_presence` enrichment happens post-insert into the _in-memory_ response only — no append-only citation_event table visible |
| `UPDATE audits SET result = result                                 |                      | $2::jsonb` removed                                                                                                                                                                                                                                         | **CLOSED in `audits` path I read**, **but `audit_evidence` UPDATE persists** | `auditEvidenceService.ts:183, 217` still does `UPDATE audit_evidence SET remediation_status = $1, post_fix_check_date = $2` and `UPDATE audit_evidence SET remediation_id = $1::uuid, …`. These are remediation columns and do not rewrite `result`, so they are _not_ the bug called out in 8 Sep — but they are mutations on an evidence row |
| Do not advertise immutability while silently mutating              | **STILL OPEN**       | "Immutable ledger" copy in `WhatIsCiteLedgerPage.tsx:143` survives unresolved. Either ship the append-only event store or downgrade the marketing claim                                                                                                    |

**Verdict:** P0.2 is **PARTIALLY CLOSED** — `audits` row is no longer patched in place; **public claim of immutability is not yet reconciled with reality**; **append-only citation_event table is not present**.

---

### P0.3 — Do not present unavailable provider coverage as verified citation testing

| Acceptance                                                                                                              | Status today                                     | Evidence                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Distinguish live AI probe / OpenRouter-mediated / web-search corroboration / estimated readiness / unavailable provider | **CLOSED in type contract, OPEN in client copy** | `ai_platform_basis ∈ {'measured','partial','estimated','real'}` typed in `shared/types/index.ts:1334`; the deterministic fallback writes `provenance.provenance:'SYNTHETIC'`. **However**: I did **not** see UI in this turn that reads `ai_platform_basis` and forces copy changes when `basis === 'estimated'` |
| Perplexity degraded flag propagates                                                                                     | **CLOSED**                                       | `aiContractGuard.ts:95` returns `{ degraded:true, attempts }` when every provider fails. The `citations:0` for Observer in the contract supports "Observer never claims real Perplexity testing"                                                                                                                 |
| Customer-facing result language follows                                                                                 | **STILL OPEN**                                   | "Whether ChatGPT, Perplexity, Claude, and Google AI cite you" copy pattern was not surveyed for the `basis === 'estimated'` guard in this turn                                                                                                                                                                   |

**Verdict:** P0.3 is **MOSTLY CLOSED**. The type contract distinguishes live/measured/estimated/real; UI copy enforcement unverified in this audit pass.

---

### P0.4 — Billing acceptance matrix

| Acceptance                                 | Status today                            | Evidence                                                                                                                                                                                                        |
| ------------------------------------------ | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Quota consumption tested                   | **NOT FOUND as test**                   | contract test for `maxCitationTestsPerMonth` vs Observer `citations:0` does not exist                                                                                                                           |
| Concurrency tested                         | **NOT FOUND as test**                   | —                                                                                                                                                                                                               |
| Failed-audit credit release                | **CLOSED in machinery, OPEN in wiring** | `creditLedger.ts:releaseReservation(reservationId)` exists; **the buggy site (Phase 13 §13.5) — `server.ts:19161` calls `consumeAuditCreditsOrThrow()` after the synthetic fallback — bypasses this machinery** |
| Provider timeouts / partial charges        | **NOT FOUND as test**                   | —                                                                                                                                                                                                               |
| Cancellation / refunds                     | **NOT FOUND as test**                   | —                                                                                                                                                                                                               |
| Share-link redaction / export / API limits | **NOT FOUND as test**                   | —                                                                                                                                                                                                               |

**Verdict:** P0.4 is **PARTIALLY CLOSED**. Reservation machinery exists. The synthetic-fallback bug still consumes a credit when contract demands no-charge. None of the seven acceptance tests are implemented.

---

### P0.5 — Customer-visible failure semantics

| Acceptance                                                 | Status today   | Evidence                                                                                                                                                                                                                                     |
| ---------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `degraded` field surfaced                                  | **CLOSED**     | `aiContractGuard.ts:95` returns `degraded:true`                                                                                                                                                                                              |
| `missingStages` array surfaced                             | **UNVERIFIED** | `args.createDegraded(failures)` is called; the field name `missingStages` was not located in this audit pass. **Risk**: the contract demands literal `missingStages:['live_ai_probe']` shape; need to confirm writer produces that exact key |
| `citation_basis` field surfaced                            | **TYPE ONLY**  | `ai_platform_basis` typed; runtime writer not confirmed in this pass                                                                                                                                                                         |
| `billable_stage_completed` field surfaced                  | **NOT FOUND**  | not in `aiContractGuard` return; not in deterministic fallback response                                                                                                                                                                      |
| Charge released or credited when billable stage incomplete | **OPEN**       | `server.ts:19161` still consumes; `releaseReservation()` exists but is **not invoked** on the synthetic fallback                                                                                                                             |

**Verdict:** P0.5 is **PARTIALLY CLOSED**. Wire `releaseReservation()` on fallback; surface `missingStages` and `billable_stage_completed` literal fields.

---

## 14.3 P1 Gaps Re-Test

| 8 Sep gap                                                     | 16 Sep status                                   | Evidence                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Methodology self-audit JSON: zero scores                      | **UNVERIFIED**                                  | not surveyed                                                                                                                                                                                                                                                       |
| "Technical Trust 15%" vs Security 6% contradiction            | **PERSISTS**                                    | not edited in this pass; out of scope                                                                                                                                                                                                                              |
| "Not heuristics" vs ML/multimodel critique copy contradiction | **PERSISTS**                                    | not edited in this pass                                                                                                                                                                                                                                            |
| `/citations` 404                                              | **POSSIBLE FIX IN CODE**, **NOT IN NAVIGATION** | `infra/queues/citationVerificationQueue.ts` exists, `controllers/citationVerification.controller.ts` exists, `controllers/citations.controllers.ts` exists. Whether route is mounted at `/api/citations` and whether `/citations` client page exists is unverified |
| `/status` 404                                                 | **STILL OPEN**                                  | no public status route found                                                                                                                                                                                                                                       |
| FAQ/guide prerender thin                                      | not surveyed this turn                          |
| Reliability: presence model set to unavailable provider       | **CLOSED in machinery**                         | `models.presence` history was the 8 Sep observation; `existenceProbe.PROBE_PROVIDERS` is authoritative now per Phase 12; `aiContractGuard` wraps the failure path                                                                                                  |
| Compliance claims Render/Neon while runtime Railway           | not surveyed                                    |
| Agency isolation/roles/noisy-neighbor                         | **partial**                                     | `featureRoutes.ts:658+` exists; `featureGate.ts:62`, `usageEnforcement.ts:18` exist                                                                                                                                                                                |
| Score Fix token handling / least-privilege                    | unverified this pass                            |
| DPA / subprocessors / incident policy                         | not surveyed                                    |

---

## 14.4 30/60/90 Day Plan Reconciliation

### Days 0–30 items still pending (per 8 Sep):

- **Deploy citation persistence fix** — `answer_presence` writes to durable storage **NOT YET IMPLEMENTED**. P0.1 still open.
- **Public lifecycle states** — `pending/ready/failed/unavailable` wired **in /api/analyze response**. ✅
- **Backfill incomplete reports** — backfill strategy not surveyed.
- **Surface provider degradation** — `degraded:true` set in `aiContractGuard`. ✅
- **Freeze billing on failed billable stages** — `server.ts:19161` still consumes. ❌
- **Billing acceptance matrix test** — none of the seven tests exist.
- **Resolve ledger architecture / change the claim** — claim unchanged.
- **Remove contradictory self-audit JSON** — not surveyed.
- **Correct infrastructure statements** — not surveyed.

### Days 31–60 items still pending:

- Append-only evidence events
- Crawl/extraction/model/score version persistence
- Provider retry dashboards
- Status and incident pages
- Support SLA
- Workspace isolation tests
- Agency export/redaction/bulk tests
- Regression matrix for pending/failed/partial/degraded/completed

### Days 61–90 items still pending:

- DPA, subprocessors, retention, deletion, incident policy
- Independent security review
- Role-based agency controls
- Queue backpressure
- Coverage-by-tier publication
- Score-version migration policy
- Controlled paid cohort metrics

---

## 14.5 Drift Newly Visible Since 8 Sep (or Carried Forward)

| Drift                                                                                                  | Status                                  |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------- |
| White-label inverted in copy vs contract (Agency→white-label in copy, contract has Signal→white-label) | **NEW post-contract-set** — Phase 13 G8 |
| `consumeAuditCreditsOrThrow()` invoked on synthetic fallback path                                      | **NEW post-contract-set** — Phase 13 G4 |
| Queries vs entities ambiguity for Observer                                                             | **PERSISTING**                          |
| Re-audit lineage drift on cached public heatmap                                                        | **NEW post-contract-set** — Phase 13 G3 |
| White-label label on Signal card + Agency card                                                         | **NEW post-contract-set** — Phase 13 G8 |

---

## 14.6 Definition of Done Status (per 8 Sep "DoD")

| DoD bullet                                                     | Today                                                                                                                                                      |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every public claim maps to a live route, API, or artifact      | ⚠ Partial — `/status` missing; `/citations` mounting unverified                                                                                            |
| Methodology is the single scoring source of record             | ⚠ Partial — `avs-v3` typed; weights self-contradiction remains                                                                                             |
| Unknown / estimated / measured / pending / failed are distinct | ✅ Typed (`ai_platform_basis`) and confirmed in writer (estimated for fallback); pending/failed wired (`answer_presence_status`, `audit_lifecycle.status`) |
| State persisted before publication                             | ⚠ Partial — `audits` row insert has the synchronous state; `answer_presence` enrichment is in-memory only                                                  |
| Citation evidence present or explicitly unavailable            | ⚠ Open — P0.1 re-opens on durable write                                                                                                                    |
| Evidence references on every score                             | ⚠ Open — `REQUIRED_FORENSIC_COMPONENTS` not enforced                                                                                                       |
| Raw versions retained                                          | ⚠ Open                                                                                                                                                     |
| No silent rewrite of `result`                                  | ✅ Closed for `audits.result`; ⚠ mutates on `audit_evidence.remediation_status` columns (acceptable)                                                       |
| Re-audits traceable                                            | ✅ `run_group_id` / `prior_run_id` plumbed                                                                                                                 |
| Automated enforcement tests per limit                          | ❌ None                                                                                                                                                    |
| Failed billable stages credit usage                            | ⚠ `releaseReservation` exists; not invoked on synthetic path                                                                                               |
| Deterministic partial-completion billing                       | ❌ Not implemented                                                                                                                                         |
| Cancellation / refund documented                               | ❌                                                                                                                                                         |
| Share links obey entitlements                                  | ⚠ Unverified                                                                                                                                               |
| Provider outage tested                                         | ❌                                                                                                                                                         |
| Queues observable                                              | ⚠ Has queues; no public dashboard                                                                                                                          |
| Degraded output labeled                                        | ✅ `provenance.provenance:'SYNTHETIC'` + `labels:[…]` writer                                                                                               |
| Public status exists                                           | ❌                                                                                                                                                         |
| Completion / failure rates monitored                           | ⚠ CustomerCostSummary exists; no public report                                                                                                             |
| SSRF tested                                                    | ⚠ Inline claims; no test surveyed                                                                                                                          |
| Retention / deletion verified                                  | ⚠                                                                                                                                                          |
| Subprocessors documented                                       | ⚠                                                                                                                                                          |
| Tenant isolation tested                                        | ⚠ Module present; tests unverified                                                                                                                         |
| Bulk concurrency controls                                      | ❌                                                                                                                                                         |
| Score Fix GH perms least-privilege / revocable                 | ⚠                                                                                                                                                          |

---

## 14.7 Bottom Line

The 8 Sep audit's headline concerns have **moved but not closed**:

| 8 Sep P0                                       | 8 Sep posture | 16 Sep posture                                                                                                                                                                |
| ---------------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0.1 Citation evidence durable before public   | FAILING       | **PARTIAL** — lifecycle vocabulary wired; **durable write of answer_presence still missing**                                                                                  |
| P0.2 Immutability vs mutation                  | CONFLICTING   | **PARTIAL** — `audits.result` no longer mutated in place; **public immutability claim unchanged**; append-only event store not present                                        |
| P0.3 Provider availability vs verified testing | FAILING       | **MOSTLY CLOSED** — `degraded:true` typed and written; UI enforcement unverified                                                                                              |
| P0.4 Billing acceptance matrix                 | UNKNOWN       | **PARTIAL** — reservation machinery exists; **7-of-7 acceptance tests missing**; synthetic fallback still consumes                                                            |
| P0.5 Failure semantics                         | FAILING       | **PARTIAL** — `degraded` field closed; **`missingStages`, `citation_basis`, `billable_stage_completed` writers not confirmed**; `releaseReservation` not invoked on synthetic |

**Headline:** The 8 Sep auditor flagged the _absence_ of these controls. The current state has **type-level controls written** and **machinery inserted** (provenance writer, credit reservation, lifecycle derivation) but **the wiring of those controls into every code path is incomplete**, **the test matrix is empty**, **the public/marketing layer contradicts the contract**, and **the synthetic fallback still charges**.

**Verdict adjustment vs 8 Sep:** Move from **"Controlled beta only"** to **"Same posture, but the architecture is now ready for the 0-30 day plan execution."** The runtime has not earned the verdict improvement yet; the type system has.

---

## 14.8 What is Authorized to Proceed

**Nothing is authorized to merge without:**

1. A `pricingContract.test.ts` that fails the build when any of `STRIPE_PRICING` / `paymentController.publicPricing` / `/pricing` HTML diverges from `PRICING` and `TIER_LIMITS`.
2. A `forensicComponents.test.ts` that flips `provenance.included_in_ledger` to `false` when any `REQUIRED_FORENSIC_COMPONENTS` is missing.
3. A `degradedCreditRelease.test.ts` that confirms `releaseReservation()` is invoked on the synthetic fallback path (closing the Phase 13 G4 bug at `server.ts:19161`).
4. A `lifecycleRegression.test.ts` that fetches a public audit at t=100ms (pending) and again at t=2000ms (ready) and asserts the response shape for each.
5. A `whiteLabelContract.test.ts` that asserts the agency signal-vs-agency `hasWhiteLabel` matrix matches the live copy.
6. The eight contract tests from Phase 13 §13.10.

**Decisions still blocking implementation** (same as Phase 13):

- **A.** White-label: Agency or Signal. **Pick one.**
- **B.** Credits on synthetic: reservation/commit/release or skip-charge-when-SYNTHETIC. **Pick one.**
- **C.** Minimum required inputs (G7). **Name the tier and missing signal.**

---

**End of Phase 14 — Production Readiness Delta (8 Sep ↔ 16 Sep).**
