# Runtime Verification Checklist

> **Operational runbook and verification record for environment-backed checks.**
> Updated per run. Environment identifier, operator, timestamp, prerequisites, command, sanitized result.

## Prerequisites

- [ ] PostgreSQL instance accessible (environment label: ___________)
- [ ] Redis instance accessible (environment label: ___________)
- [ ] OpenRouter API key configured (environment label: ___________)
- [ ] Resend API key configured (environment label: ___________)
- [ ] Stripe keys configured (environment label: ___________)
- [ ] URLScan/other provider keys configured (environment label: ___________)
- [ ] Worker deployment ready (environment label: ___________)
- [ ] Staging environment deployed (environment label: ___________)

## Verification Runs

### Run 1

**Operator:** ___________  
**Timestamp:** ___________  
**Environment:** ___________  
**Commit SHA:** ___________

| Check                                | Command | Exit Code | Sanitized Result | Evidence Ref                        |
| ------------------------------------ | ------- | --------- | ---------------- | ----------------------------------- |
| PostgreSQL connectivity              |         |           |                  | `postgres-results.md`               |
| PostgreSQL migrations                |         |           |                  | `postgres-results.md`               |
| PostgreSQL ownership/isolation       |         |           |                  | `postgres-results.md`               |
| PostgreSQL audit persistence         |         |           |                  | `postgres-results.md`               |
| Redis connectivity                   |         |           |                  | `redis-results.md`                  |
| Queue enqueue/consume                |         |           |                  | `redis-results.md`                  |
| Worker startup/readiness             |         |           |                  | `redis-results.md`                  |
| Worker graceful shutdown             |         |           |                  | `redis-results.md`                  |
| Worker job processing                |         |           |                  | `redis-results.md`                  |
| OpenRouter auth request              |         |           |                  | `provider-results.md`               |
| Resend email delivery                |         |           |                  | `provider-results.md`               |
| Stripe checkout/webhook              |         |           |                  | `provider-results.md`               |
| Cross-workspace audit access         |         |           |                  | `runtime-verification-checklist.md` |
| Same-workspace audit access          |         |           |                  | `runtime-verification-checklist.md` |
| Direct ownership audit access        |         |           |                  | `runtime-verification-checklist.md` |
| Unauthenticated audit access         |         |           |                  | `runtime-verification-checklist.md` |
| Prompt Intelligence tier enforcement |         |           |                  | `runtime-verification-checklist.md` |
| Signup → verification → login        |         |           |                  |                                     |
| Authenticated analyze → result       |         |           |                  |                                     |
| Result persists after refresh        |         |           |                  |                                     |
| Billing UI credit states             |         |           |                  |                                     |
| Prompt Intelligence flow             |         |           |                  |                                     |

**Overall Result:** ___________  
**Known Exceptions:** ___________  
**Rollback Plan:** ___________

---

### Run 2

**Operator:** ___________  
**Timestamp:** ___________  
**Environment:** ___________  
**Commit SHA:** ___________

| Check                                | Command | Exit Code | Sanitized Result | Evidence Ref                        |
| ------------------------------------ | ------- | --------- | ---------------- | ----------------------------------- |
| PostgreSQL connectivity              |         |           |                  | `postgres-results.md`               |
| PostgreSQL migrations                |         |           |                  | `postgres-results.md`               |
| PostgreSQL ownership/isolation       |         |           |                  | `postgres-results.md`               |
| PostgreSQL audit persistence         |         |           |                  | `postgres-results.md`               |
| Redis connectivity                   |         |           |                  | `redis-results.md`                  |
| Queue enqueue/consume                |         |           |                  | `redis-results.md`                  |
| Worker startup/readiness             |         |           |                  | `redis-results.md`                  |
| Worker graceful shutdown             |         |           |                  | `redis-results.md`                  |
| Worker job processing                |         |           |                  | `redis-results.md`                  |
| OpenRouter auth request              |         |           |                  | `provider-results.md`               |
| Resend email delivery                |         |           |                  | `provider-results.md`               |
| Stripe checkout/webhook              |         |           |                  | `provider-results.md`               |
| Cross-workspace audit access         |         |           |                  | `runtime-verification-checklist.md` |
| Same-workspace audit access          |         |           |                  | `runtime-verification-checklist.md` |
| Direct ownership audit access        |         |           |                  | `runtime-verification-checklist.md` |
| Unauthenticated audit access         |         |           |                  | `runtime-verification-checklist.md` |
| Prompt Intelligence tier enforcement |         |           |                  | `runtime-verification-checklist.md` |
| Signup → verification → login        |         |           |                  |                                     |
| Authenticated analyze → result       |         |           |                  |                                     |
| Result persists after refresh        |         |           |                  |                                     |
| Billing UI credit states             |         |           |                  |                                     |
| Prompt Intelligence flow             |         |           |                  |                                     |

**Overall Result:** ___________  
**Known Exceptions:** ___________  
**Rollback Plan:** ___________

---

## Authorization Test Cases

| Case                                               | Expected Result                               | Actual Result | Evidence |
| -------------------------------------------------- | --------------------------------------------- | ------------- | -------- |
| Owner reads own audit                              | `200`                                         |               |          |
| Same-workspace member reads shared/workspace audit | Expected product-policy result                |               |          |
| Workspace B user reads workspace A audit UUID      | `403` or non-disclosing `404`                 |               |          |
| Unauthenticated user reads audit UUID              | `401`                                         |               |          |
| Deleted membership reads prior audit UUID          | `403` or `404`                                |               |          |
| Public-share route reads a private audit UUID      | Denied unless valid public-share token exists |               |          |

## Billing UI Credit States

| State             | Expected UI Output               | Actual Output | Evidence |
| ----------------- | -------------------------------- | ------------- | -------- |
| Real zero balance | `0`                              |               |          |
| Loading…          | Skeleton/loading state           |               |          |
| Unavailable       | `Unavailable` + retry affordance |               |          |
| Unlimited         | `Unlimited`                      |               |          |

## Prompt Intelligence Tier Enforcement

| Tier      | Expected Result | Actual Result | Evidence |
| --------- | --------------- | ------------- | -------- |
| Observer  | `402` or `403`  |               |          |
| Starter   | `402` or `403`  |               |          |
| Alignment | `200`           |               |          |
| Signal    | `200`           |               |          |
| Agency    | `200`           |               |          |
| Scorefix  | `200`           |               |          |

## Prompt Intelligence Full Flow Test

| Step                                           | Expected Result                                   | Actual Result | Evidence |
| ---------------------------------------------- | ------------------------------------------------- | ------------- | -------- |
| Create account                                 | `201` + verification email sent                   |               |          |
| Verify account                                 | `200` + user.is_verified = true                   |               |          |
| Login                                          | `200` + JWT + refresh cookie                      |               |          |
| Authenticated session                          | `200` on `/api/auth/me`                           |               |          |
| Prompt Intelligence page loads                 | `200` + React renders                             |               |          |
| Enter valid inputs (URL, prompt, answer, mode) | Form accepts input                                |               |          |
| Click Run                                      | POST `/api/content/prompt-intelligence-report`    |               |          |
| HTTP request observed                          | Request with `Authorization: Bearer <JWT>`        |               |          |
| JWT accepted                                   | `authRequired` passes                             |               |          |
| Tier/quota accepted                            | `usageGate` + `requireTier('alignment')` pass     |               |          |
| OpenRouter request actually made               | Server calls OpenRouter with `OPENROUTER_API_KEY` |               |          |
| AI response actually received                  | OpenRouter returns completion                     |               |          |
| Server transforms response                     | `callAIProvider` returns structured report        |               |          |
| HTTP success response                          | `200` + JSON report                               |               |          |
| React receives response                        | `promptReport` state updated                      |               |          |
| Report rendered                                | `PromptReportPanel` displays report               |               |          |
| Refresh page                                   | Report persists or re-fetches correctly           |               |          |

## Prompt Intelligence Adversarial Tests

| Scenario                     | Expected Result               | Actual Result | Evidence |
| ---------------------------- | ----------------------------- | ------------- | -------- |
| Invalid input (missing URL)  | `400` validation error        |               |          |
| Expired/invalid JWT          | `401`                         |               |          |
| Insufficient tier (Observer) | `402` or `403`                |               |          |
| Quota exhausted              | `429` or `402`                |               |          |
| OpenRouter failure (5xx)     | `503` or graceful degradation |               |          |
| Malformed provider response  | `500` or structured error     |               |          |
| Network failure              | `503` or timeout handling     |               |          |
| Double-click Run             | Single request (idempotency)  |               |          |
| Page refresh during request  | No duplicate, no crash        |               |          |
| Request timeout              | `504` or timeout handling     |               |          |
| Server 500                   | `500` + error logging         |               |          |

## Provider Sanitized Results Template

| Provider   | Environment | Capability Checked             | Command/Request Class | Sanitized Result |
| ---------- | ----------- | ------------------------------ | --------------------- | ---------------- |
| OpenRouter |             | Authenticated model request    |                       |                  |
| Resend     |             | Email verification delivery    |                       |                  |
| Stripe     |             | Checkout session creation      |                       |                  |
| Stripe     |             | Webhook signature verification |                       |                  |
| URLScan    |             | URL scan submission            |                       |                  |

---

**Sign-off:** ___________  
**Date:** ___________  
**Release Candidate SHA:** ___________
