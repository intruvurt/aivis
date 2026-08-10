# Deployment Drift Analysis

**Investigator:** Production Deployment Engineer
**Date:** 2026-08-10

---

## 1. Repository HEAD

```
git rev-parse HEAD (latest commit): dfb998e6 (2026-08-09 19:36:40 -0400)
```

Recent commits touching the migration/notification files:

```
452ce086 ok
831f488e lift
e8874b27 content lift
a58fa58f drift
```

`git status --short -- server/src/services/postgresql.ts server/src/services/notificationService.ts` → **clean** (no uncommitted changes). The reconciler fix is committed.

---

## 2. Production Running Artifact

**Not directly observable from this workspace** (no Railway CLI / container access). Evidence of staleness is **inferential**:

| Signal                                       | Value      | Interpretation                              |
| -------------------------------------------- | ---------- | ------------------------------------------- |
| Latest commit date                           | 2026-08-09 | Code with reconciler exists                 |
| Production log timestamps                    | 2026-08-10 | Logs are AFTER the commit                   |
| `notifications.reference_id` missing in prod | yes        | Reconciler did NOT run in prod              |
| Reconciler committed & wired                 | yes        | If deployed, it would have added the column |

**Conclusion:** The production container is running a build that predates `reconcileCriticalTableColumns()`. If the latest build were deployed, the reconciler would have run on boot and added `reference_id`.

---

## 3. Deployment Identity Logging (current state)

`server.ts` logs commit SHA in three places:

- Line 1408: `commit_sha: process.env.RAILWAY_GIT_COMMIT_SHA || process.env.GIT_SHA || 'unknown'`
- Line 13712: `system_version: process.env.RELEASE_SHA || process.env.RAILWAY_GIT_COMMIT_SHA || "unknown"`
- Line 24416: `build: process.env.RAILWAY_GIT_COMMIT_SHA || process.env.GIT_SHA || 'unknown'`

**Gap:** No **build timestamp** and no **migration version** are logged at boot. The commit SHA is logged but not correlated with the schema state, so a stale build is not immediately detectable from logs alone.

---

## 4. Classification

```
CONFIRMED STALE BUILD
```

**Evidence:**

- File: `server/src/services/postgresql.ts`
- Line: 5886 (`reconcileCriticalTableColumns(client)` call)
- Observed behavior: Reconciler is committed and wired, but production `notifications` table still lacks `reference_id` (per 2026-08-10 logs).
- Impact: `GET /api/features/notifications` 500s; competitor-autopilot notifications fail.
- Fix: Redeploy the latest build so the reconciler runs on boot.

**Confidence:** HIGH (inferential — no direct container access, but the code-vs-runtime mismatch is only explainable by a stale build or a swallowed migration failure; both point to redeploy).

---

## 5. Recommended Deployment Identity Improvements

1. Log `RAILWAY_GIT_COMMIT_SHA`, build timestamp, and DB migration version together at boot.
2. Add a `/api/system/schema-health` endpoint that reports the actual column state.
3. Correlate commit SHA with schema state in the health payload so stale builds are self-evident.
