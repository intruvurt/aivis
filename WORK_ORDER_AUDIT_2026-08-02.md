# AiVIS Work Order Audit

Date: 2026-08-02
Owner: Copilot execution pass
Scope: Doc Sync, Exposure Audit, Deep Module Audit, x402/A2A Payment Hardening

## Validation Commands

- `npm.cmd --prefix client run typecheck`
- `npm.cmd --prefix server run typecheck`
- `npm.cmd --prefix client run audit:routes`
- `npm.cmd --prefix client run analyze:routes`

All commands above passed in this run.

---

## Phase 1 — Documentation Sync

### Drift Table

| doc surface                       | drift found                                                                                                                           | fix applied                                                                                                          | needs human review |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------ |
| `client/src/pages/HelpCenter.tsx` | Citation testing described as fixed ChatGPT/Claude/Google path; did not reflect grounded annotation extraction and current model set. | Updated copy to brand-agnostic query generation, `url_citation` annotation parsing, and current grounded engine set. | No                 |
| `server/src/services/README.md`   | Operator-level methodology for citation reality testing not mirrored outside service file.                                            | Added short operator section documenting 4-step flow and interpretation caveats.                                     | No                 |
| `CHANGELOG.md`                    | Missing release-level trace for route hardening + fallback + citation tester additions.                                               | Added `2.1.1` entry with added/changed/hardened sections.                                                            | No                 |

### Evidence

- `server/src/services/README.md:59`
- `client/src/pages/HelpCenter.tsx:222`
- `client/src/pages/HelpCenter.tsx:578`
- `client/src/pages/HelpCenter.tsx:615`

---

## Phase 2 — Exposure/Drift Audit

### Route/Surface Findings

| surface                                                           | status                                                            | risk     | evidence                                                                                                                                                  |
| ----------------------------------------------------------------- | ----------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Drift-agent route visibility (`/drift-agent`, `/app/drift-agent`) | blocked in visibility resolver + guard + redirects + audit script | Low      | `client/src/navigation/routeVisibility.ts`, `client/src/navigation/routeGuards.ts`, `client/public/_redirects`, `client/scripts/audit-route-exposure.mjs` |
| Route manifest coverage checks in CI                              | partial before this pass (exposure audit only)                    | Medium   | Added CI route-manifest check using existing script                                                                                                       |
| Public benchmark endpoints (`/api/sonar/*`)                       | explicit public allowlist with rationale test                     | Accepted | `server/src/tests/routeProtectionMatrix.test.ts`                                                                                                          |

### Remediation Applied

- Added CI step: `Route manifest audit`.
- Evidence: `.github/workflows/ci.yml:87`

### Addendum — Legacy Benchmark Surface (explicit answer)

- `legacyBenchmarkService.ts` is **not mounted to a live HTTP route**.
- Current usage is import-only via `server/src/scripts/importLegacyBenchmarkCorpus.ts`.
- Public benchmark runtime routes are mounted from `sonarBenchmarkRoutes.ts` and `server.ts` (`app.use('/api/sonar', ...)`).
- Why still in tree: it supports historical corpus ingestion and coverage aggregation for benchmark corpus backfill, not request-path serving.
- Evidence:
  - `server/src/scripts/importLegacyBenchmarkCorpus.ts:3`
  - `server/src/server.ts:4196`
  - `server/src/services/legacyBenchmarkService.ts`

### Addendum — Public Benchmark Acceptance Provenance

- Current acceptance rationale is codified in route protection tests as an allowlist reason (`public benchmark datasets and aggregates`).
- This is a **test-encoded rationale**, not a discovered product/security ADR in this pass.
- Treat as accepted-by-test, pending explicit product/security sign-off artifact.
- Evidence:
  - `server/src/tests/routeProtectionMatrix.test.ts:18`

---

## Phase 3 — Deep Module Audit (benchmark / analytics / cite-ledger / dataset / registry)

### Findings (ordered by severity)

1. Medium: silent collector failures in evidence validation could hide extraction regressions.
   - Evidence: `server/src/services/visibility/evidenceValidation/EvidenceValidator.ts` had catch blocks swallowing exceptions.
   - Fix: replaced swallow-only catches with structured warnings including audit id.

2. Medium: visibility intelligence and realtime visibility routes had auth but no per-tier request throttling on high-cost endpoints.
   - Evidence: `server/src/routes/visibilityIntelligenceRoutes.ts`, `server/src/routes/realtimeVisibilityRoutes.ts`.
   - Fix: added `tieredRateLimit('api_default')` to pipeline/probe/ingest/start/stream/history endpoints.

3. Low: deterministic citation rate service contains multiple hard-fallback `catch { return null; }` paths where source-level errors are intentionally muted.
   - Evidence: `server/src/services/deterministicCitationRateMeasurement.ts:423`, `server/src/services/deterministicCitationRateMeasurement.ts:445`, `server/src/services/deterministicCitationRateMeasurement.ts:467`.
   - Action: flagged for follow-up telemetry hardening (not behavior-changed in this pass to avoid noise in hot paths).

4. Low: benchmark pipeline currently seeds synthetic dimension/platform values for comparison rows.
   - Evidence: `server/src/services/benchmarkPipelineService.ts` (`seededScore`, `buildDimensionScores`, `buildPlatformRates`).
   - Action: flagged for product/ops decision (disclose synthetic mode in UI/API metadata or migrate to measured data source).

### Explicit Determination: Is `citationTester.ts` Grounded?

Verdict: **Partially grounded, not strictly grounded end-to-end.**

What is grounded:

- The pipeline fetches live search results via `fetchWebSearchResults()` (Bing scrape) and injects them into scoring prompts via `buildCitationPrompt(..., searchResults)`.
- Primary ChatGPT path uses OpenAI Responses API web search and reads `url_citation` annotations (`callOpenAIWebSearch`).
- Primary Google path uses Gemini grounding metadata (`groundingChunks`) via `callGeminiGrounded`.
- Perplexity direct path is explicitly web-grounded (`sonar` retrieval path).

What is not strictly grounded:

- If direct grounded calls fail, the fallback path uses OpenRouter text output parsing (`parseScorePagesFromResponse`) and mention heuristics (`analyzeMention`) to infer mention/citation state from model text.
- That fallback does not require machine-verifiable `url_citation`/grounding metadata for acceptance; it is prompt-scored and parser/heuristic-derived.

Important scope clarification:

- `groundingValidator.ts` is part of the audit grounding subsystem and is **not** the final gate for `citationTester.ts` mention/citation acceptance in this execution path.

Conclusion for correctness tracking:

- Current implementation is **hybrid**: grounded-first with ungrounded fallback acceptance paths.
- Therefore the answer to “is it purely real grounded checks?” is **No**.

### Fixes Applied in This Pass

- `server/src/services/visibility/evidenceValidation/EvidenceValidator.ts`
- `server/src/routes/visibilityIntelligenceRoutes.ts`
- `server/src/routes/realtimeVisibilityRoutes.ts`

### Addendum — EvidenceValidator Failure Semantics (explicit answer)

- Collector failures are now logged with structured warnings and `auditId` context.
- `validateAll()` still returns `{ evidence, findings }` (possibly partial) and does **not** propagate collector failure state to callers as a hard error.
- Caller impact: `verifyDetection()` consumes returned evidence and proceeds, so this is observability hardening, not strict fail-closed validation.
- Evidence:
  - `server/src/services/visibility/evidenceValidation/EvidenceValidator.ts`
  - `server/src/services/visibility/evidenceValidation/verifyDetection.ts:8`

---

## Phase 4 — x402/A2A Payment Hardening

### Checklist (10 controls)

| control                                              | status             | evidence                                                                                   |
| ---------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------ |
| x402 master enable flag                              | Pass               | `server/src/middleware/x402Gate.ts` (`X402_ENABLED`)                                       |
| Canonical network/scheme validation                  | Pass               | `server/src/mcp/paymentConfig.ts` (`validateX402ConfigOrThrow`)                            |
| Optional testnet-only enforcement gate               | Pass (added)       | `server/src/mcp/paymentConfig.ts` (`X402_ENFORCE_TESTNET_ONLY`)                            |
| Wallet env consistency across entry points           | Pass (hardened)    | `server/src/server.ts:1175` fallback now includes `X402_WALLET_ADDRESS` and `AIVIS_WALLET` |
| Facilitator verification timeout and retry           | Pass               | `server/src/middleware/x402PaymentGate.ts` (`httpFetch` with timeout/attempts)             |
| Anonymous payment requirement fallback (402 payload) | Pass               | `server/src/middleware/x402PaymentGate.ts`                                                 |
| Authenticated user bypass for hybrid UX              | Pass (intentional) | `server/src/routes/a2aAnalysisRoutes.ts` + `x402PaymentGate` behavior                      |
| Paid endpoint abuse throttling                       | Pass               | `server/src/routes/a2aAnalysisRoutes.ts` (`express-rate-limit`)                            |
| Discovery endpoint for agent payment negotiation     | Pass               | `server/src/server.ts` (`/.well-known/x402`)                                               |
| CI/static audit for route exposure regression        | Pass               | `.github/workflows/ci.yml` + client route audit scripts                                    |

### Additional Hardening Applied

- Normalized x402 facilitator defaults to canonical config in `x402PaymentGate`.
- Sanitized `X402_SUPPORTED_CHAINS` parsing and empty-list fallback.
- Clarified startup warning to include all accepted wallet envs.

### Reconciliation Against Requested 10 Controls (explicit)

| requested control                                                                    | status in codebase                      | notes                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------ | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1) Verification, not trust (server-side proof gate before execute)                   | **Partial**                             | A2A route path gates on facilitator verify (`verifyX402Payment` + `x402PaymentGate`), but `x402PaymentGate` checks truthy `paymentVerification` only. Separate `x402Gate` path accepts any `x-payment` header presence without facilitator verify. |
| 2) Exact-match challenge/response (chain/token/amount/recipient per issued 402)      | **Not demonstrated in local gate code** | Local custom gate path does not perform per-request exact field matching. SDK-backed `buildX402Middleware` may enforce this internally, but this pass found no explicit local assertion for all payable paths.                                     |
| 3) Replay protection (persist redeemed proof IDs, reject reuse)                      | **Present in MCP paid-jobs path only**  | `payments.transaction_hash` unique + duplicate rejection implemented for `mcp/tools/run_audit`; not established as universal across all x402-gated endpoints.                                                                                      |
| 4) Idempotency on retries (distinct from replay)                                     | **Present in MCP paid-jobs path only**  | `paid_jobs.idempotency_key` upsert and unique constraints are implemented in paid-jobs flow; not generalized across all paid routes.                                                                                                               |
| 5) Rate limiting independent of payment                                              | **Present**                             | A2A analysis endpoints enforce `analysisRateLimit`; additional route-level throttling exists on heavy endpoints.                                                                                                                                   |
| 6) Pricing derived from real per-model cost                                          | **Absent**                              | Static price maps and fixed per-request values are used; no measured model-cost derivation layer identified in this pass.                                                                                                                          |
| 7) Secrets handling (facilitator keys/signing secrets)                               | **Not explicitly covered**              | This pass validated wallet/address/network config consistency, but not full secret lifecycle controls (rotation, scoping, storage policy, redaction policy).                                                                                       |
| 8) Append-only audit logging (timestamp/tool/amount/chain/payer/facilitator/outcome) | **Partial**                             | MCP paid path persists payment rows with key fields; A2A/custom gate path primarily logs 402 events and verify outcomes, not a unified append-only payment audit ledger across all paid routes.                                                    |
| 9) Testnet-first rollout default posture                                             | **Partial / risk noted**                | Canonical network default is mainnet in production unless env overrides. Optional `X402_ENFORCE_TESTNET_ONLY` blocks mainnet only when enabled. This is opposite the strict default-safe posture request.                                          |
| 10) Kill switch                                                                      | **Present**                             | `X402_ENABLED` gates x402 behavior.                                                                                                                                                                                                                |

### Testnet Default Answer (explicit)

- `X402_SUPPORTED_CHAINS` default (when unset) in `x402PaymentGate` is `evm,svm`.
- Canonical `X402_NETWORK` default in `paymentConfig.ts` is:
  - production: `eip155:8453` (Base mainnet)
  - non-production: `eip155:84532` (Base Sepolia)
- `X402_ENFORCE_TESTNET_ONLY` is optional and only blocks mainnet if enabled.
- Therefore, with production defaults and no explicit override, posture is **not testnet-first by default**.
- Evidence:
  - `server/src/middleware/x402PaymentGate.ts:32`
  - `server/src/mcp/paymentConfig.ts:7`
  - `server/src/mcp/paymentConfig.ts:68`

### x402Middleware.ts Status (explicit)

- `x402Middleware.ts` is **active** and mounted through `mcpTools.routes.ts` for `POST /api/mcp/tools/run_audit`.
- It is distinct from `x402Gate.ts` and `x402PaymentGate.ts` and currently represents a third x402 path with different enforcement semantics.
- Evidence:
  - `server/src/routes/mcpTools.routes.ts:22`
  - `server/src/routes/mcpTools.routes.ts:92`
  - `server/src/server.ts:4170`

### Authenticated Bypass Clarification

- In `x402PaymentGate`, authenticated bypass condition is `!!req.user?.id`.
- A2A routes do not include `authRequired` in their local middleware chain; they rely on whatever upstream auth context is present.
- Audit/reconciliation distinction between "paid via x402" and "bypassed via auth" is not unified in a single append-only payment log across all x402-gated paths in this pass.
- Evidence:
  - `server/src/middleware/x402PaymentGate.ts:55`
  - `server/src/middleware/x402PaymentGate.ts:60`
  - `server/src/routes/a2aAnalysisRoutes.ts:33`
  - `server/src/server.ts:4202`

---

## Mainnet Rollout Gates (manual sign-off)

1. Set `X402_ENFORCE_TESTNET_ONLY=true` in staging and validate all payable routes with testnet proofs.
2. Confirm facilitator reliability under load (error budget + latency SLO) and verify no false 402 on paid proofs.
3. Run canary with `X402_ENABLED=true` on one non-critical payable endpoint.
4. Verify ledger/billing reconciliation for x402-paid calls vs credit-ledger events.
5. Only then disable testnet guard and move selected routes to mainnet network values.

---

## Net Result

- Phase 1 complete with doc drift corrected.
- Phase 2 complete with route manifest audit now in CI.
- Phase 3 complete for low-risk fixes and medium-risk telemetry/rate-limit hardening.
- Phase 4 complete for pragmatic hardening without forcing production behavior changes.
