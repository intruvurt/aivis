# Production Incident Triage - Login 500 + Polling Loop

**Date**: 2026-09-13
**Severity**: CRITICAL - Login outage + unbounded polling
**Status**: Login 500 FIXED, polling loop requires server-side log correlation

---

## Priority 1: `/api/auth/login` 500 — ✅ FIXED

### Root Cause

`recoverTierFromPayments()` in `server/src/services/entitlementGuard.ts` queried `SELECT tier FROM payments` — but the `payments` table had no `tier` column. Every Observer-tier login hit this query, got `column "tier" does not exist`, and the error bubbled up to a 500.

### Fix Applied

1. **Schema fix** (`server/src/services/postgresql.ts`):

   ```sql
   ALTER TABLE payments ADD COLUMN IF NOT EXISTS tier VARCHAR(40);
   ALTER TABLE payments ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
   CREATE INDEX idx_payments_user_status_completed ON payments(user_id, status, completed_at DESC) WHERE status = 'completed';
   ```

2. **Defense-in-depth** (`server/src/services/entitlementGuard.ts`):
   - Wrapped `recoverTierFromPayments` in try/catch
   - Logs errors but returns `null` (graceful degradation)
   - Login proceeds even if tier recovery fails

### Verification Needed

- [ ] Deploy to Railway
- [ ] Test login with Observer-tier account
- [ ] Confirm no 500 in logs
- [ ] Confirm `tier` and `completed_at` columns exist in production `payments` table

---

## Priority 2: Polling Loop — ⚠️ REQUIRES SERVER LOG CORRELATION

### Evidence

Console shows `citations/generate-queries` 403 and `features/notifications?limit=25` 401 repeating **~38 times consecutively** with nothing else interleaved. This is a polling mechanism firing on a fixed interval with no backoff on auth failure.

### Code Review Findings

**`useNotifications` (client/src/hooks/useNotifications.ts)** — ✅ CORRECT

- 120s base poll interval, max 240s backoff
- Stops on 401/403 for 5 minutes (`authBlockedUntilMsRef`)
- Pauses when tab is hidden
- Has 8s minimum gap between fetches

**`useFeatureStatus` (client/src/hooks/useFeatureStatus.ts)** — ✅ CORRECT

- `FEATURE_STATUS_POLL_MS` base, max 300s backoff
- Pauses when tab is hidden
- Resets on success

**`apiFetch` retry path (client/src/api/core.ts)** — ✅ CORRECT

- On 401, calls `tryRefreshTokenOnce()` (deduplicated via `refreshUserInFlight`)
- Retries once with new token
- Throws on retry 401 (no infinite loop)

**`ALOEDashboardPage` (client/src/views/ALOEDashboardPage.tsx)** — ⚠️ POTENTIAL CULPRIT

- Fires `generate-queries` + `notifications` on every `token` change
- If `token` changes identity repeatedly (e.g., auth store re-normalizing), this re-fires
- No backoff on 403

### Most Likely Explanation

The 38 requests are from **multiple components each independently firing their initial fetch on mount**, and something is causing repeated remounts. Possible causes:

1. React error boundary catching and remounting
2. Auth store updating `token` on every render (normalization producing new strings)
3. Service worker (`sw.js?v=aivis-sw-v25`) re-initializing and triggering page reload

### What to Get Before Fixing

1. **Console timestamps** — turn on "Show timestamps" in DevTools Console (gear icon) to get requests/second
2. **Network tab HAR export** — full request log with timing
3. **Server logs** — correlate the 38 requests with server-side timestamps
4. **React DevTools** — check if components are remounting

### Recommended Fix (Once Root Cause Confirmed)

Add a **global auth-block guard** in `apiFetch` that stops all requests for 5 minutes after a 401/403, similar to the per-hook guards already in place:

```typescript
// client/src/api/core.ts
let _globalAuthBlockUntilMs = 0;

function isGloballyAuthBlocked(): boolean {
  return Date.now() < _globalAuthBlockUntilMs;
}

function recordGlobalAuthBlock() {
  _globalAuthBlockUntilMs = Date.now() + 5 * 60_000;
}

// In apiFetch, before any fetch:
if (isGloballyAuthBlocked() && !isAnon) {
  throw new ApiError("AUTH_BLOCKED", { status: 401 });
}

// After any 401/403 response:
if (res.status === 401 || res.status === 403) {
  recordGlobalAuthBlock();
}
```

This ensures that once any endpoint returns 401/403, **all subsequent requests stop for 5 minutes** until the user explicitly re-authenticates.

---

## Priority 3: `/api/user/refresh` 401 — ⚠️ EXPECTED IF SESSION EXPIRED

### Evidence

Console shows `refresh` returning 401, confirming the session is genuinely invalid (not a CORS/header issue).

### Code Review

**`/api/user/refresh` (server/src/routes/authRoutes.ts:625)** — ✅ CORRECT

- Returns 401 if no refresh token cookie
- Returns 401 if refresh token invalid/expired
- Returns 401 if user not found

### Client-Side Gap

The client should **clear the session and redirect to login** when refresh fails, not keep retrying. Check `authStore.refreshUser()` error handling:

```typescript
// client/src/stores/authStore.ts:457
refreshUserInFlight = (async () => {
  // ... refresh logic
  if (!res.ok) {
    // Should: set({ user: null, token: null, isAuthenticated: false })
    // Should: redirect to /login
  }
})();
```

### Recommended Fix

Ensure `refreshUser` clears all auth state on failure and triggers a redirect to `/login`. This prevents the "stuck polling" state where the app thinks it's authenticated but every request fails.

---

## Summary

| Issue                | Status        | Action                                      |
| -------------------- | ------------- | ------------------------------------------- |
| Login 500            | ✅ Fixed      | Deploy schema + code fix                    |
| Polling loop         | ⚠️ Needs data | Get timestamps + server logs                |
| Refresh 401 handling | ⚠️ Needs fix  | Clear session + redirect on refresh failure |

### Immediate Next Steps

1. **Deploy login fix** — unblocks all Observer-tier logins
2. **Capture console with timestamps** — get requests/second for polling loop
3. **Pull server logs** — correlate with console timestamps
4. **Add global auth-block guard** — once polling root cause confirmed

### Files Modified

- `server/src/services/postgresql.ts` — added `tier` and `completed_at` columns
- `server/src/services/entitlementGuard.ts` — added try/catch in `recoverTierFromPayments`

### Files Needing Review (Post-Data-Collection)

- `client/src/api/core.ts` — add global auth-block guard
- `client/src/stores/authStore.ts` — ensure session clear on refresh failure
- `client/src/views/ALOEDashboardPage.tsx` — investigate token-change re-render loop
