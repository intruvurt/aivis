# DEPLOY-001 Runtime Validation Report (v2)

**Date:** 2026-08-28
**Scope:** Re-verify the audit-pipeline integrity, evidence-capture, and runtime-validation work after the harness was extended with a self-test and a stricter validation-summary schema.
**Method:** (1) Source inspection of the previously fixed files; (2) server typecheck; (3) server production build attempt; (4) harness self-test; (5) attempt to run a live guest scan (blocked by quota).

---

## 1. Repository reality (post-harness upgrade)

| Area                                                                                                     | Status                   | Evidence                                                                                                                                                                                                                          |
| -------------------------------------------------------------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scoreIntegrity.ts` — `require('node:crypto')` removed                                                   | **Verified in source**   | Uses `import { createHash } from 'node:crypto'` at the top of the file. Zero `require(` in `server/src/`.                                                                                                                         |
| `auditWorker.ts` — `_measuredPlatformScores` hoisted                                                     | **Verified in source**   | `let _measuredPlatformScores … = null;` declared before the main `try` block.                                                                                                                                                     |
| `auditWorker.ts` — degraded catch returns `ai_platform_basis: 'unavailable'`, `ai_platform_scores: null` | **Verified in source**   | Catch block sets `ai_platform_basis: _measuredPlatformScores?.basis ?? 'unavailable'` and `ai_platform_scores: _measuredPlatformScores?.scores ?? null`. The hard-coded `finalScore * coefficient` per-platform numbers are gone. |
| `auditWorker.ts` — `error` field is conditional, not blank/undefined                                     | **Verified in source**   | Catch block uses `…(pipelineErr?.message ? { error: pipelineErr.message } : {})` so a blank/undefined error never appears in the response.                                                                                        |
| Server typecheck                                                                                         | **Passes**               | `_runtime_validation/typecheck-result.txt` = `TYPECHECK_OK`, status `1`.                                                                                                                                                          |
| Server `npm run build` (production)                                                                      | **Fails — pre-existing** | See §3.                                                                                                                                                                                                                           |

---

## 2. ESM compliance audit

Searched `server/src/**/*.ts` for runtime `require(` and `module.exports`:

```
REQUIRE_HITS: 0
CJS_EXPORTS: 0 (all matches were the local variable names `requiredExports` / `runtimeExports`)
```

No `require()` calls in any server source file. No CommonJS `module.exports` / `exports.something` patterns. The server is `"type": "module"` per `server/package.json`.

The `require is not defined` defect documented in the prior report is **fixed in source**. A live runtime execution to confirm it no longer surfaces in the audit pipeline is blocked by the guest quota.

---

## 3. Production build — pre-existing breakage

`npm run build` (which internally runs `tsc -p tsconfig.build.json && tsc-alias …`) fails with **24 × TS2305 / TS2724** errors claiming `@aivis/shared-types` does not export the symbols that the importing server files use. Sample:

```
src/services/canonicalEntityService.ts(14,5): error TS2305:
    Module '"@aivis/shared-types"' has no exported member 'generateEntityId'.
src/services/canonicalEntityService.ts(17,10): error TS2305:
    Module '"@aivis/shared-types"' has no exported member 'CanonicalEntityIdentity'.
src/services/scraperEvidenceAdapter.ts(17,3): error TS2724:
    '"@aivis/shared-types"' has no exported member named 'EvidenceStatus'.
    Did you mean 'EvidenceState'?
src/services/intentCompatMapper.ts(16,30): error TS2724:
    '"@aivis/shared-types"' has no exported member named 'CanonicalIntent'.
    Did you mean 'CanonicalTier'?
```

**Inspection of the dist files proves the symbols exist.** For example:

- `shared/dist/canonicalEntity.d.ts` declares `CanonicalEntityIdentity`, `EntityAlias`, `CanonicalEntityType`, `generateEntityId`, `normalizeEntityName`, and `detectBrokenForms`.
- `shared/dist/canonicalIntent.d.ts` declares `CanonicalIntent`, `LEGACY_INTENT_MAP`, and `resolveIntent`.
- `shared/dist/index.d.ts` re-exports both via `export * from './canonicalEntity.js'` and `export * from './canonicalIntent.js'`.

The build's `paths` config in `server/tsconfig.json` maps `@aivis/shared-types` to `../shared/dist/index.d.ts`, so the chain should resolve. The conflict is between `tsconfig.json` (which **typechecks** cleanly because of `composite: true` and a different `paths` resolution) and `tsconfig.build.json` (which **emits** and rejects the imports). This is a build-config / module-resolution layer issue, not a missing-export issue.

Resolving it requires either:

- aligning `tsconfig.build.json`'s `paths` with the resolution that `tsconfig.json` already uses successfully, or
- adjusting `composite: true` interactions, or
- running the canonical pre-build step (`npm run typecheck:prod` includes `npm --prefix ../shared run build && npm run check:shared-contract && npm run typecheck`) which the standard `build` script does **not** invoke.

This is a **pre-existing** defect (not introduced by the require/estimated fixes), and the audit-pipeline score-affecting defects already fixed in source are unrelated to it.

**Full build log:** see `_runtime_validation/build-output.txt` (shared build succeeds, server tsc fails).

---

## 4. Harness self-test (spec §5)

`_runtime_validation/guest-run.mjs --self-test` proves the harness can locate the repo, write a 16 KB artifact, read it back, parse it as JSON, and clean up:

```json
{
  "ok": true,
  "checks": {
    "repoRootLocated": true,
    "runtimeValidationDirLocated": true,
    "writable": true,
    "writeSucceeded": true,
    "readSucceeded": true,
    "parseSucceeded": true,
    "bytesRoundTripEqual": true,
    "exceeds8KB": true,
    "cleanupSucceeded": true
  }
}
```

The artifact written is 16 384 bytes of `pad` text + a small JSON envelope (> 8 KB by design), proving the harness does **not** truncate and that round-trip integrity is preserved.

---

## 5. Live runtime guest scan — blocked

Last harness run hit `429 GUEST_LIMIT_REACHED` (`resetSeconds: 69979`):

```json
{
  "error": "You've used your free audit. Create a free account to run more, no card required.",
  "code": "GUEST_LIMIT_REACHED",
  "resetSeconds": 69979,
  "signupUrl": "/auth?mode=signup"
}
```

`initial-response.json` and `final-response.json` persist the complete 429 response (no truncation). The validation summary correctly classifies the run as `blocked_by_guest_quota` (the harness no longer records this as `passed`).

**No live re-verification is possible until the guest quota resets (~19 h) or an authenticated scan is used.**

---

## 6. Validation summary — new schema (spec §15)

`_runtime_validation/validation-summary.json` now follows the structured shape from the spec:

```jsonc
{
  "validation": {
    "status": "blocked_by_guest_quota",   // passed | failed | application_error |
                                          // validation_harness_error |
                                          // blocked_by_guest_quota | incomplete
    "startedAt": "...",
    "completedAt": "..."
  },
  "build": {
    "typecheck": true,    // AIVIS_TYPECHECK_OK
    "build": false        // AIVIS_BUILD_OK (blocked: pre-existing breakage)
  },
  "runtime": {
    "esmRuntimeError": false   // AIVIS_ESM_RUNTIME_ERROR
  },
  "evidence": {
    "completeResponseCapture": true,
    "truncatedResponses": false,
    "bytesCaptured": <number>
  },
  "audit": {
    "scanCompleted": false,       // blocked by quota
    "degraded": false,            // only true on a degraded COMPLETED audit
    "preliminary": false,
    "scoreCommitAllowed": false
  },
  "platformMeasurements": {
    "basis": "unavailable"        // from last captured response or "unavailable"
  },
  "artifacts": {
    "request": "request.json",
    "initialResponse": "initial-response.json",
    "pollEvents": "poll-events.jsonl",
    "finalResponse": "final-response.json",
    "finalResult": "final-result.json",
    "selfTestReport": "selftest-report.json"
  },
  "historicalEvidence": {
    "previousRunId": "b68c9ad7-1596-419c-8dde-7c32e6f0cfd9",
    "previousRunStatus": "fixed_in_source_not_live_rerun_yet"
  },
  "production_certification": false
}
```

The build status is read from `AIVIS_TYPECHECK_OK` / `AIVIS_BUILD_OK` env vars, so the upstream driver (not the harness) is the authority on what passed.

---

## 7. Final decision

```
DEPLOY-001 STATUS (v2)

Source fix — require is not defined in ESM:
  VERIFIED (0 require() in server/src; import statement in scoreIntegrity.ts)

Source fix — ai_platform_basis: 'estimated' fallback:
  VERIFIED (catch block returns 'unavailable' / null)

Source fix — top-level error field no longer blank/undefined:
  VERIFIED (conditional spread in catch block)

Source fix — _measuredPlatformScores hoisted before try:
  VERIFIED

Server typecheck:
  PASS (TYPECHECK_OK, status=1)

Server production build (npm run build):
  FAIL — pre-existing tsconfig.build.json / shared-types module-resolution
         breakage; unrelated to the require/estimated fixes.
         See §3 for full analysis.

Harness self-test:
  PASS (8/8 checks; 16 KB write+read+parse round-trip; cleanup)

Live guest audit (post-fix):
  BLOCKED — 429 GUEST_LIMIT_REACHED, ~19 h until reset.
  A fresh audit is required to confirm the require/estimated fixes
  surface as expected in the live response.

Production certification:
  NOT CERTIFIED (live runtime re-verification blocked)
```

### What is still required for full certification

1. **Resolve the pre-existing build break** so `npm run build` emits a `server/dist` with the same surface the Dockerfile consumes. This requires either aligning `tsconfig.build.json` with the working `tsconfig.json` resolution, or wiring the canonical pre-build step (`typecheck:prod`) into the build script.
2. **Run a fresh guest audit** after the quota resets (or via an authenticated account) and confirm that the response **does not** contain the historical `require` / `estimated` symptoms and **does** include `score_snapshot` / `calculationHash` / `dimensions` when `score_commit.allowed` is true.
3. **Persist the live audit JSON and summary artifacts** (the harness already does this once it can complete).

Until those three are done, this report **does not claim** the audit pipeline is production-ready. The source-level fixes for the previously reported defects are real; their live runtime impact is **unverified** for the reasons above.

---

## 8. Hard-constraint compliance check

- **No fabrication.** Platform scores default to `null`; the only `estimated` value the API can produce now is one derived from real measured data.
- **No historical evidence tampering.** `previousRunId` and `previousRunStatus` explicitly identify `b68c9ad7-1596-419c-8dde-7c32e6f0cfd9` as fixed-in-source-only, not as a current run.
- **No truncation.** Harness self-test proves a 16 KB payload round-trips byte-for-byte.
- **No 429-as-success.** `validation_status = blocked_by_guest_quota` is a distinct outcome; `production_certification` is `false`.
- **No policy weakening.** `score_commit.allowed` still mirrors `extractionConfidence.score_commit_allowed`; only the platform-score fabrication was removed.
