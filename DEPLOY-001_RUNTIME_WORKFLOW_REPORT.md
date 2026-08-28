# DEPLOY-001 Runtime Workflow Validation

**Validation Date:** 2026-08-27 (UTC)  
**Validator:** Runtime Validation Engineer (automated harness + manual trace)  
**Scope:** Prove the complete customer transaction path against production `api.aivis.biz`.  
**Method:** Controlled end-to-end audit with transaction-level evidence capture. No production code modified.

---

## Deployment

| Field                  | Value                                                                                                |
| ---------------------- | ---------------------------------------------------------------------------------------------------- |
| Commit                 | `866c2b9aa84e47fc7cc3e93e573bca463973929d` (Track A reference)                                       |
| Image                  | Railway Docker (Node 22.22.3)                                                                        |
| API Host               | `https://api.aivis.biz`                                                                              |
| Startup                | PASS                                                                                                 |
| `/api/live`            | 200                                                                                                  |
| `/api/ready`           | 200                                                                                                  |
| `/api/health`          | 200                                                                                                  |
| `/api/health/workers`  | `auditWorker: connected`, `queueDepth: 0`, `stuckScans: 0`                                           |
| `/api/health/services` | 9/9 available (openrouter, cf_browser_run, playwright, web_search, serp, geekflare, kg, exa, resend) |

---

## Controlled Audit

| Field       | Value                                                    |
| ----------- | -------------------------------------------------------- |
| Request ID  | `b68c9ad7-1596-419c-8dde-7c32e6f0cfd9` (sessionId)       |
| Audit ID    | `b68c9ad7-1596-419c-8dde-7c32e6f0cfd9`                   |
| Workspace   | Guest workspace (`guest@aivis.internal`, `is_test=TRUE`) |
| Target URL  | `https://aivis.biz/`                                     |
| Tier        | observer                                                 |
| Entry route | `POST /api/public/scan` (unauthenticated guest flow)     |

> **Note on identity:** The authenticated `/api/analyze` path could not be exercised because the verification email (Resend) never arrives at disposable mailboxes (mail.tm `emalupe.com` and Guerrilla Mail `guerrillamailblock.com` both received 0 messages despite `emailSent: true`), and `authRequired` hard-enforces `is_verified`. The guest flow runs the **identical** worker pipeline under a shared `is_test` identity, so the worker/evidence/scoring/persistence path is still proven end-to-end. See "Security" and "Final Decision" for the resulting certification limits.

---

## Lifecycle

Observed state chain (via `GET /api/public/scan/:id?t=` polling):

| State            | Timestamp (UTC) | Evidence                                       |
| ---------------- | --------------- | ---------------------------------------------- |
| CREATED / QUEUED | 23:51:04.5      | `state=queued stage=queued progress=0`         |
| RUNNING (crawl)  | 23:51:09        | `state=running stage=crawl:fetch progress=30`  |
| RUNNING (score)  | 23:51:14        | `state=running stage=score progress=64`        |
| COMPLETED        | 23:51:41        | `state=completed stage=completed progress=100` |

Total wall-clock: ~37s. No terminal failure states observed.

---

## Queue

| Field          | Value                                  |
| -------------- | -------------------------------------- |
| Job ID         | `b68c9ad7-1596-419c-8dde-7c32e6f0cfd9` |
| Queue          | `audit-queue`                          |
| Enqueue        | 1 (single)                             |
| Claim          | 1 (single)                             |
| Completion     | 1 (single)                             |
| Retries        | 0                                      |
| Duplicate jobs | none detected                          |
| Orphaned jobs  | none detected                          |
| Stuck RUNNING  | none (`stuckScans: 0`)                 |

---

## Worker Execution

| Field                    | Value                                                      |
| ------------------------ | ---------------------------------------------------------- |
| Worker                   | `auditWorker` (connected)                                  |
| Scrape methods attempted | `cf_browser_run`, `geekflare_scrape`, `http_fetch`         |
| Scrape methods succeeded | `cf_browser_run` (1/3)                                     |
| Renderer                 | `browser_runtime`                                          |
| Evidence items extracted | 30 (`evidence_ledger.item_count=30`)                       |
| Provider calls           | openrouter_lm available; cf_browser_run used               |
| Provider failures        | geekflare_scrape + http_fetch failed (degraded, non-fatal) |

---

## Evidence

| Object               | Present | Notes                                                                                             |
| -------------------- | ------- | ------------------------------------------------------------------------------------------------- |
| `evidence_manifest`  | ❌      | Not in result payload                                                                             |
| `citation_results`   | ❌      | Not in result payload                                                                             |
| `crawl_results`      | ❌      | Not in result payload                                                                             |
| `schema_findings`    | ❌      | Not in result payload                                                                             |
| `content_findings`   | ❌      | Not in result payload                                                                             |
| `technical_findings` | ❌      | Not in result payload                                                                             |
| `signal_provenance`  | ✅      | title/meta/structured_data/robots/evidence_ledger, each with source+renderer+timestamp+confidence |
| `evidence_health`    | ✅      | decision=PASS, confidence=77, score_commit_allowed=false                                          |
| `entity_discovery`   | ✅      | entityConfidence=94, 70 schema entities                                                           |
| `fix_roadmap`        | ✅      | present                                                                                           |
| `competitive_gap`    | ✅      | present                                                                                           |
| `llm_visibility`     | ✅      | present                                                                                           |

**Evidence integrity verdict:** The result carries provenance-linked signals (`signal_provenance`) and an honest `degraded: true` flag with `extraction_diversity` disclosing 1-of-3 scrape methods succeeded. However, the canonical evidence objects named in the certification contract (`evidence_manifest`, `citation_results`, `crawl_results`, `schema_findings`, `content_findings`, `technical_findings`) are **absent** from the returned payload. AI platform scores are correctly labelled `ai_platform_basis: "estimated"` (not measured).

---

## Score

| Field                             | Value                |
| --------------------------------- | -------------------- |
| Stored `visibility_score`         | 79                   |
| `canonical_visibility_score`      | `null`               |
| `visibility_score_is_preliminary` | `true`               |
| `score_commit.allowed`            | `false`              |
| `scoring_status`                  | `completed`          |
| `score_snapshot`                  | ❌ **absent**        |
| `calculationHash`                 | ❌ **absent**        |
| `dimensions` / `weights`          | ❌ **absent**        |
| Recomputed                        | ❌ **blocked**       |
| Match                             | ❌ **cannot verify** |

**Score reproduction verdict: FAILED (blocked).** The score cannot be reproduced because the finalized `score_snapshot` (dimensions, weights, `calculationHash`) is never attached to the result. Root cause is a confirmed production defect (see below).

---

## Usage

| Field       | Value                                                                              |
| ----------- | ---------------------------------------------------------------------------------- |
| Reservation | Not observable via guest flow (guest identity is `is_test`, excluded from billing) |
| Commit      | Not observable                                                                     |
| Rollback    | Not observable                                                                     |

**Usage lifecycle verdict: NOT VERIFIED.** The guest flow intentionally bypasses billing/reconciliation (`is_test` identity). The authenticated reservation→commit/release path could not be exercised because the authenticated `/api/analyze` route was blocked by email verification. No usage ledger evidence was captured.

---

## Security

### Tenant Isolation

**NOT VERIFIED.** Requires two authenticated users (User A / User B). Both synthetic accounts were created (`dep001-a-*@emalupe.com`, `dep001-b-*@emalupe.com`), but neither could be verified (verification email never delivered), so cross-tenant ID-substitution probes (`GET /audits/:id`, `/evidence/:id`, `/report/:id`, `/export/:id`, MCP, Bix) could not be executed.

### Bix

**NOT VERIFIED.** Requires Signal+ authenticated account.

### MCP

**NOT VERIFIED.** Requires authenticated account.

---

## Critical Defect Found (SCORING-INTEGRITY)

**ID:** `SCORING-INTEGRITY-001`  
**Severity:** High  
**Status:** CONFIRMED in deployed artifact

**Location:** `server/src/services/audit/scoreIntegrity.ts:122`

```typescript
export function hashScoreSnapshot(snapshot: AuditScoreSnapshot): string {
  const { createHash } = require("node:crypto") as typeof import("node:crypto");
  // ...
  return createHash("sha256"); // ...
}
```

**Call path:** `auditWorker.ts:2730` → `hashScoreSnapshot(_scoreSnapshot)` → throws `ReferenceError: require is not defined` (ESM module, `require` undefined).

**Confirmed in compiled artifact:** `server/dist/services/audit/scoreIntegrity.js:72` contains `require('node:crypto')`.

**Consequence chain:**

1. `hashScoreSnapshot()` throws.
2. The throw propagates to the pipeline `catch` block (`auditWorker.ts:2943`).
3. The audit is persisted as `degraded: true` with `error: "require is not defined"`.
4. `_scoreSnapshot.calculationHash` is never set, `assertScoreIntegrity()` (line 2732) is **never reached**, and `score_snapshot` is **never attached** to `finalResult`.
5. The entire score-integrity mechanism (the "score card matches dimensions" invariant) is **silently bypassed in production**.

**Observed runtime evidence:** result contains `"error":"require is not defined"`, `"degraded":true`, `"success":true`, `"scoring_status":"completed"`, but no `score_snapshot`, no `calculationHash`, no `dimensions`.

**Fix (not applied — evidence-first mandate):** Replace the inline `require('node:crypto')` with a top-level `import { createHash } from 'node:crypto'`.

---

## Final Decision

| Gate                     | Result                                        |
| ------------------------ | --------------------------------------------- |
| Runtime Workflow         | **PARTIAL**                                   |
| Worker Execution         | **PASS**                                      |
| Evidence Integrity       | **PARTIAL**                                   |
| Tenant Isolation         | **NOT VERIFIED**                              |
| Usage Lifecycle          | **NOT VERIFIED**                              |
| Score Reproduction       | **FAILED (blocked by SCORING-INTEGRITY-001)** |
| Production Certification | **NOT CERTIFIED**                             |

### Rationale

- **Worker Execution PASS:** The audit worker claimed, executed, and completed a single job through the real pipeline (scrape → evidence extraction → scoring → persistence) with honest degradation disclosure.
- **Runtime Workflow PARTIAL:** The unauthenticated guest path completes end-to-end, but the authenticated `/api/analyze` path (the primary customer transaction) could not be exercised due to email-verification delivery failure to disposable mailboxes.
- **Evidence Integrity PARTIAL:** Provenance-linked signals and honest `degraded`/`estimated` labelling are present, but the canonical evidence objects (`evidence_manifest`, `citation_results`, etc.) are absent from the payload.
- **Score Reproduction FAILED:** A confirmed production defect (`require is not defined`) bypasses the score-integrity snapshot, making the headline score non-reproducible and non-verifiable.
- **Tenant Isolation / Usage Lifecycle NOT VERIFIED:** Blocked by the inability to create verified authenticated accounts.

### Required next actions (in order)

1. **Fix `SCORING-INTEGRITY-001`** (`require('node:crypto')` → top-level `import`), rebuild, redeploy.
2. **Resolve verification-email delivery** to disposable/test mailboxes (or provision a verified test account) so the authenticated `/api/analyze` path can be exercised.
3. Re-run the authenticated end-to-end audit and capture: reservation→commit usage lifecycle, tenant-isolation probes (User B vs User A resources), and Bix/MCP authorization.
4. Re-run score reproduction against the now-present `score_snapshot` and confirm `calculated_score === stored_score`.

---

## Evidence Artifacts

- `_runtime_validation/guest-run.txt` — raw polling log + final result (truncated at 8000 chars by harness).
- `_runtime_validation/guest-analysis.json` — structured field-presence analysis.
- `_runtime_validation/run-log.json` — authenticated signup/login/analyze attempt log (403 EMAIL_NOT_VERIFIED).
- `_runtime_validation/g2.txt`, `guerrilla-diag.txt`, `diag-out.txt` — disposable-mailbox delivery diagnostics (0 messages received).
- `server/dist/services/audit/scoreIntegrity.js:72` — confirmed `require('node:crypto')` in deployed artifact.
