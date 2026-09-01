# Phase 7 — Frontend Production Validation

**Status: PARTIALLY VERIFIED / E2E BLOCKED BY AUTH SESSION**
**Date: 2026-08-31**
**Environment: https://aivis.biz (Cloudflare Pages) + https://api.aivis.biz (Railway)**

---

## Infrastructure Checks (Static) — ALL PASSED

| Check              | Route / Endpoint        | Expected             | Actual                                                                                      | Status  |
| ------------------ | ----------------------- | -------------------- | ------------------------------------------------------------------------------------------- | ------- |
| API health         | `GET /api/health`       | 200 JSON             | `{"status":"ok","degraded":false}`                                                          | ✅ Pass |
| SPA root           | `GET /`                 | 200 Vite HTML        | Vite HTML                                                                                   | ✅ Pass |
| SPA scan route     | `GET /app/scan`         | 200 Vite HTML        | Vite HTML — SPA shell only; app health confirmed by browser-level ProtectedRoute test below | ✅ Pass |
| Static sitemap     | `GET /sitemap.xml`      | 200 XML              | XML content                                                                                 | ✅ Pass |
| 404 catch-all      | `GET /notafile`         | 404 HTML             | 404 HTML                                                                                    | ✅ Pass |
| Auth gate response | `GET /app/scan`         | 200 (auth-protected) | 200                                                                                         | ✅ Pass |
| ProtectedRoute     | Unauthenticated browser | Sign-in UI           | Sign-in UI renders                                                                          | ✅ Pass |
| Console errors     | Headless browser        | None                 | None (headless, unauthenticated session — this execution only)                              | ✅ Pass |
| Network failures   | Non-analytics hosts     | None                 | None (this execution only; not a proxy for authenticated scan API requests)                 | ✅ Pass |

---

## Authenticated Scan Flow — NOT EXERCISED

The critical end-to-end journey has **not been executed**:

```
/app/scan → paste URL → submit → audit completion → result screen
```

### Blocker: No Authenticated Session

The Playwright test runner (`BrowserSession`) starts with an empty browser context.
No `AIVIS_STORAGE_STATE` is set. The test navigates to `/app/scan` and hits the
`ProtectedRoute` auth gate, which renders the "Sign in to continue" page instead of
`AnalyzeCognitionView`. The `input[placeholder="paste url"]` selector exists in the
source code (`AnalyzeCognitionView.tsx:676`) but is never rendered for unauthenticated users.

### Root Cause

```
BrowserSession (no storage_state)
  → GET /app/scan → 200
  → ProtectedRoute renders "Sign in to continue"
  → fill_input("input[placeholder='paste url']") → not_found
  → run_audit_flow returns {status: "failed", reason: "url input not found"}
```

This is **expected behavior**, not a wiring defect. The auth gate is working correctly.

---

## What the Evidence Proves

| Assertion                    | Evidence                                                                                                    | Verdict     |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------- |
| `/scan` serves SPA           | HTTP 200 + Vite HTML via curl                                                                               | ✅ Verified |
| `/app/scan` serves SPA       | HTTP 200 + Vite HTML via curl (SPA shell only; route health confirmed by browser ProtectedRoute test below) | ✅ Verified |
| Auth gate exists             | `ProtectedRoute` renders sign-in UI for unauthenticated browser                                             | ✅ Verified |
| `paste url` selector in code | `AnalyzeCognitionView.tsx:676` has `placeholder="paste url"`                                                | ✅ Verified |
| Console baseline clean       | No errors in headless browser (this execution only)                                                         | ✅ Verified |
| Network baseline clean       | No real 5xx/expected failures (this execution only; not a proxy for authenticated scan API requests)        | ✅ Verified |

## What Remains Unverified

| Check                       | Status     | Notes                                          |
| --------------------------- | ---------- | ---------------------------------------------- |
| `auth_precondition`         | 🔴 BLOCKED | Needs `AIVIS_STORAGE_STATE` with valid session |
| `audit_flow_reaches_result` | 🔴 BLOCKED | Same — depends on auth                         |
| `score_ring_renders`        | 🔴 BLOCKED | Depends on audit flow                          |
| `live_cached_indicator`     | 🔴 BLOCKED | Depends on audit flow                          |
| `external_link_target`      | 🔴 BLOCKED | Depends on audit flow                          |
| `engine_chips`              | 🔴 BLOCKED | Depends on audit flow                          |
| `rescan_button`             | 🔴 BLOCKED | Depends on audit flow                          |
| `share_button`              | 🔴 BLOCKED | Depends on audit flow                          |
| `proof_query_copy`          | 🔴 BLOCKED | Depends on audit flow                          |

---

## Test Agent Improvements Applied

### 1. `assert_authenticated_scan_flow()` — New hard-gate tool

Added to `BrowserSession` in `aivis_testing_agent.py`. Before touching any UI:

```python
auth = session.assert_authenticated_scan_flow()
# Returns one of:
#   {status: "authenticated", reason: "..."}  → proceed
#   {status: "auth_required", reason: "AIVIS_STORAGE_STATE absent/invalid..."}
#   {status: "input_missing", reason: "Authenticated but paste-url input not found"}
```

### 2. `run_audit_flow()` — Now fails fast on auth

Updated to call `assert_authenticated_scan_flow()` before attempting to fill the URL.
No more silent `not_found` — the failure is diagnostic.

### 3. `scenario_auth_precondition` — First scenario in SCENARIOS

Runs before all other scenarios. Fails loudly with:

```
AUTH PRECONDITION FAILED [auth_required]:
AIVIS_STORAGE_STATE was absent/invalid/expired.
Expected authenticated /app/scan.
Received ProtectedRoute sign-in state.
Export a valid storage_state.json from an authenticated browser session
and set AIVIS_STORAGE_STATE to its path.
```

---

## How to Unblock

### Option A — Supply authenticated storage state (recommended for CI)

1. Authenticate in a real browser at https://aivis.biz
2. Export storage state: `BrowserContext.storageState()` → `storage_state.json`
3. Set `AIVIS_STORAGE_STATE=/path/to/storage_state.json` in CI environment
4. Re-run: `python aivis_testing_agent.py --mode deterministic`

### Option B — Dedicated test account + session fixture

Create a test account with known credentials, provision its session via a
pre-flight login step in the test runner using the real auth flow
(`/api/auth/signin` or OAuth). Store the resulting `storage_state.json`
as a CI secret/artifact.

### Option C — Mistral agent mode (dynamic)

Run with `--mode agent` and a `MISTRAL_API_KEY`. The agent can perform
login interactions before executing the scan flow, but this requires
test credentials in the environment and exercises the real auth API.

---

## Phase 7 Hard Certification Gate

The following chain must complete in full before Phase 7 can be certified:

```
VALID AUTH SESSION
       ↓
/app/scan
       ↓
AnalyzeCognitionView
       ↓
paste URL
       ↓
submit
       ↓
real audit execution
       ↓
audit reaches terminal result state
       ↓
result screen
       ↓
score / engines / evidence / controls
```

**Until that entire chain completes, all 9 downstream items remain BLOCKED — not passed.**

---

## Next Execution Outcomes

After supplying `AIVIS_STORAGE_STATE`, the next run must produce one of:

**Outcome A — Full chain succeeds:**

```
AUTH PRECONDITION: PASS
AUDIT FLOW: PASS
RESULT SCREEN: PASS
PHASE 7: VERIFIED
```

**Outcome B — Auth succeeds, workflow breaks:**

```
AUTH PRECONDITION: PASS
AUDIT FLOW: FAIL
FAILURE: <actual production defect>
PHASE 7: BLOCKED
```

**Outcome B is the important one.** Once authentication is working, the test harness must
classify subsequent failures as actual production defects — not auth failures. The failure
mode must be precise and attributable to the correct layer.

---

## Phase 7 Disposition

**PARTIALLY VERIFIED / E2E BLOCKED BY AUTH SESSION**

Infrastructure checks: PASS
Authenticated business journey: NOT EXERCISED

The auth gate is functioning correctly. The scan workflow itself remains
unverified until an authenticated session is supplied to the test runner.

**Certification gate is open for Phase 7 only after a successful
authenticated execution of `audit_flow_reaches_result`.**
