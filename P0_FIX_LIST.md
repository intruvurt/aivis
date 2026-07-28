# P0 Fix List — Blocking Issues (Immediate)

This file enumerates critical production blockers, exact file locations, current behavior, impact, severity, recommended fixes, and validation steps.

1. Edge SPA fallback (Cloudflare Pages)

- File(s):
  - client/public/_redirects
  - client/dist/_redirects (artifact)
  - client/dist/404.html
- Current behavior: Pages previously rejected `/* /index.html 200` as infinite-loop. Some Pages deploys served index.html but returned HTTP 404 for deep links (e.g., /auth). Build logs show index.html copied → 404.html but the splat redirect was flagged.
- Business impact: Users see 404 for deep links; authentication flow breaks; major UX regression.
- Severity: P0
- Fix:
  1. Ensure client/public/_redirects exists and contains exactly: `/* /index.html 200` OR rely on client/dist/404.html (index shell copied to 404.html). Do not include conflicting redirect rules that strip .html.
  2. Ensure tools/copy-public-assets.mjs is run as part of build and copies _redirects/_headers into client/dist.
  3. Add CI guard to fail if client/dist/_redirects or client/dist/404.html are missing.
- Validation:
  - curl -i -H "Accept: text/html" "https://aivis.biz/auth?mode=signin" -> HTTP/2 200 & <div id="root"></div>
  - Verify Pages deploy artifact includes _redirects / 404.html.

2. Authentication integration and token handling

- File(s) to inspect:
  - server/src/controllers/auth*
  - server/src/middleware/auth*
  - server/src/routes/_auth_
  - client/src/auth/**/*
- Current behavior: Not fully validated. Potential for client auth to be stubbed or cookies/tokens stored insecurely.
- Business impact: Users locked out or session replay/vulnerabilities; possible revenue loss and account compromise.
- Severity: P0
- Fix:
  1. Confirm client calls server endpoints for login/signup; remove any client-side mocked auth.
  2. Use httpOnly, Secure cookies for refresh/session cookies OR implement OIDC with secure refresh token rotation.
  3. Enforce authRequired middleware on protected routes; enforce entitlements from server side via policyKernel.
- Validation:
  - E2E: signup -> cookie set (httpOnly) -> navigate protected routes -> pass
  - Expired token, forged token tests -> server returns 401

3. AI pipeline reproducibility & audit trail

- File(s) likely impacted:
  - server/src/services/aiProviders.ts
  - server/src/services/answerPresenceService.ts
  - server/src/services/scoringEngine.ts
  - server/src/workers/**
- Current behavior: AI calls made but not guaranteed to be logged with model metadata and prompt/response hashes.
- Business impact: Scores and remediation cannot be defensibly audited or reproduced; legal/risk exposure.
- Severity: P0
- Fix:
  1. Create ai_runs table and agent_runs table with full metadata (model, version, params, promptHash, responseHash, tokenUsage, pipelineVersion, retrievedDocuments)
  2. Instrument every model call to persist a run record and link to citation/evidence rows.
  3. Ensure ledger rows reference ai_runs for traceability.
- Validation:
  - Create sample run and replay from stored prompt & model id -> verify reproducible or clearly marked non-deterministic with randomness metadata.

4. Workers / Queues idempotency and DLQ

- File(s): server/src/workers/* and server/src/infra/queues/*
- Current behavior: Workers may not implement idempotency keys or DLQ by default.
- Business impact: Duplicate writes, billing errors, inconsistent ledger state.
- Severity: P0
- Fix:
  1. Add idempotency_key to all job payloads.
  2. Implement processed_jobs table to mark completions and prevent re-processing.
  3. Configure retry/backoff and route failed jobs to a 'dataset-visibility-dlq' queue after N attempts.
- Validation:
  - Simulate job failure, confirm DLQ messages and visibility in admin UI.

5. CI guard for artifact integrity

- File(s): .github/workflows/*, tools/copy-public-assets.mjs
- Current behavior: Build may succeed without verifying _redirects/_headers in client/dist.
- Business impact: Deployments without SPA fallback cause customer-facing 404s.
- Severity: P0
- Fix:
  1. Add a CI job step after build to run node ./tools/copy-public-assets.mjs and verify client/dist/_redirects or client/dist/404.html present; fail otherwise.
- Validation:
  - Run CI on a branch and verify failure when missing redirects file.
