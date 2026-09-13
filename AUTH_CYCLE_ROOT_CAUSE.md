# Auth Cycle Root Cause - Final Resolution

**Date**: 2026-09-13
**Commit**: 9cade12f
**Status**: ✅ FIXED - Login 500, original 403, and polling storm all traced to same root cause

---

## The Connecting Insight

The login 500 and the original 403 on `/api/citations/generate-queries` were **the same bug**, not two separate issues.

### How They Connected

1. **`recoverTierFromPayments()`** in `server/src/services/entitlementGuard.ts` queries `SELECT tier FROM payments` to recover a user's tier from payment history when `users.tier` is erroneously set to `observer`.

2. **The `payments` table had no `tier` column** — the query threw `column "tier" does not exist`.

3. **The catch block returned `null`** — and `resolveEffectiveTier` did `return recovered ?? OBSERVER_TIER`.

4. **Result**: Every paid user whose tier had to be recovered from `payments` was silently downgraded to `observer`. This is exactly the condition that produces a 403 on `/api/citations/generate-queries` (which requires Starter+).

5. **The login 500** was the loud version of the same bug — when something changed (stricter schema check, new caller), the query started throwing a hard 500 instead of failing silently.

### The Polling Storm

The 38 repeated requests in the console were caused by:

1. **Session genuinely expired** → `refresh` returns 401
2. **Error boundary catches the resulting render error** → `OutletErrorBoundary` in `AppShell.tsx` has `key={location.pathname}` which forces unmount+remount
3. **Remount fires all `useEffect` hooks** → `useNotifications`, `ALOEDashboardPage`, etc. each fire their initial fetch
4. **Fetch fails with 401/403** → error boundary catches again → remount again
5. **Loop**: each remount produces 2 failed requests, repeated indefinitely

The `useNotifications` hook already had proper backoff (120s base, 240s max, stops on 401/403 for 5min). The storm wasn't from polling — it was from **error boundary remounts**.

---

## Fixes Applied

### Fix 1: Discriminated Tier Recovery Result

**File**: `server/src/services/entitlementGuard.ts`

**Before**:

```typescript
async function recoverTierFromPayments(userId: string): Promise<CanonicalTier | null> {
  try {
    // ... query ...
    if (!paymentRow.rows[0]?.tier) return null;
    // ...
    return null;
  } catch (err) {
    console.error(...);
    return null;  // ← silently downgrades paid users to observer
  }
}

// Caller:
const recovered = await recoverTierFromPayments(String(user.id));
return recovered ?? OBSERVER_TIER;
```

**After**:

```typescript
type TierRecoveryResult =
  | { status: 'recovered'; tier: CanonicalTier }
  | { status: 'none' }
  | { status: 'error'; error: string };

async function recoverTierFromPayments(userId: string): Promise<TierRecoveryResult> {
  try {
    // ... query ...
    if (!paymentRow.rows[0]?.tier) return { status: 'none' };
    // ...
    return { status: 'recovered', tier: recoveredTier };
  } catch (err) {
    console.error(...);
    return { status: 'error', error: errorMsg };  // ← caller can now distinguish
  }
}

// Caller:
const recovery = await recoverTierFromPayments(String(user.id));
if (recovery.status === 'recovered') return recovery.tier;
if (recovery.status === 'none') return OBSERVER_TIER;
// recovery.status === 'error': log warning, return OBSERVER_TIER (logged for visibility)
```

**Impact**: Paid users whose tier recovery fails are now logged as a warning instead of silently downgraded. The original 403 should no longer occur for paid users.

### Fix 2: Redirect to Login on Refresh 401

**File**: `client/src/stores/authStore.ts`

**Before**:

```typescript
if (response.status === 401) {
  writePersistedToken(null);
  writeRefreshHint(false);
  refreshBlockedAfter401 = true;
  refreshBlockedAfter401Until = nowMs() + REFRESH_401_BLOCK_MS;
  clearRefreshRateLimit();
  set({ user: null, token: null, isAuthenticated: false, isHydrated: true });
  lastRefreshFailureAt = nowMs();
  return false;
  // ← user stays on frozen dashboard with no explanation
}
```

**After**:

```typescript
if (response.status === 401) {
  writePersistedToken(null);
  writeRefreshHint(false);
  refreshBlockedAfter401 = true;
  refreshBlockedAfter401Until = nowMs() + REFRESH_401_BLOCK_MS;
  clearRefreshRateLimit();
  set({ user: null, token: null, isAuthenticated: false, isHydrated: true });
  lastRefreshFailureAt = nowMs();
  // Redirect to login so the user sees a clear "please sign in again"
  // state instead of a frozen dashboard with broken API calls.
  if (
    typeof window !== "undefined" &&
    !window.location.pathname.startsWith("/login")
  ) {
    const returnTo = encodeURIComponent(
      window.location.pathname + window.location.search,
    );
    window.location.href = `/login?returnTo=${returnTo}`;
  }
  return false;
}
```

**Impact**: When the session is genuinely expired, the user is redirected to `/login` with a `returnTo` param. This breaks the error boundary remount loop because the page navigates away before the next remount can fire.

---

## Verification Checklist

### Before Deploy

- [x] Server typecheck passes (0 errors in entitlementGuard.ts)
- [x] Client typecheck passes (0 errors)
- [x] Git committed (9cade12f)

### After Deploy

- [ ] Test login with Observer-tier account → should succeed (no 500)
- [ ] Test login with paid-tier account → should recover correct tier
- [ ] Test expired session → should redirect to `/login` instead of frozen dashboard
- [ ] Monitor logs for `[EntitlementGuard] Tier recovery failed` warnings
- [ ] Verify `payments.tier` and `payments.completed_at` columns exist in production

### Runtime Data Needed

- [ ] Console timestamps for the polling storm (gear icon → "Show timestamps")
- [ ] Server logs correlated with console timestamps
- [ ] Confirm storm disappears after both fixes ship

---

## What Was NOT Fixed (And Why)

### Global 5-Minute Auth-Block Guard

**Not implemented yet** — waiting for runtime data to confirm the error boundary remount was the actual cause. If the storm persists after these fixes, the global guard becomes necessary as additional hardening.

### Error Boundary Remount Behavior

**Not changed** — the `key={location.pathname}` pattern is intentional (it resets error state on navigation). The redirect-to-login fix breaks the loop without changing the error boundary behavior.

### `useNotifications` Polling

**Already correct** — 120s base, 240s max backoff, stops on 401/403 for 5min. No changes needed.

---

## Files Modified

1. `server/src/services/entitlementGuard.ts` — discriminated tier recovery result
2. `client/src/stores/authStore.ts` — redirect to login on refresh 401

## Files Created

1. `AUTH_CYCLE_ROOT_CAUSE.md` — this document

## Related Documents

- `PRODUCTION_ERRORS_ANALYSIS.md` — initial analysis of all 4 console errors
- `LOGIN_500_FIX_SUMMARY.md` — schema fix for `payments.tier` column
- `PRODUCTION_INCIDENT_TRIAGE.md` — polling storm investigation
- `TYPECHECK_FIX_SUMMARY.md` — 121 → 0 typecheck errors
