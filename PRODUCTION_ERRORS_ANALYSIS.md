# Production Error Analysis - Browser Console Errors

**Date**: 2026-09-13
**Source**: Browser console errors from api.aivis.biz
**Severity**: MIXED - Some expected, some critical

---

## Executive Summary

The browser console shows **4 distinct error patterns** from the production API:

| Endpoint                          | Status | Severity    | Root Cause                                |
| --------------------------------- | ------ | ----------- | ----------------------------------------- |
| `/api/citations/generate-queries` | 403    | ⚠️ Expected | Tier gating (Observer tier)               |
| `/api/features/notifications`     | 401    | ⚠️ Expected | Unauthenticated request                   |
| `/api/user/refresh`               | 401    | ⚠️ Expected | No refresh token cookie                   |
| `/api/auth/login`                 | 500    | 🚨 CRITICAL | Missing `tier` column in `payments` table |

**Key Finding**: The 500 error on `/api/auth/login` is caused by a **database schema mismatch** - the code queries a `tier` column that doesn't exist in the `payments` table.

---

## 1. `/api/citations/generate-queries` - 403 Forbidden

### Status

**EXPECTED BEHAVIOR** - Tier gating working correctly

### Evidence

```typescript
// server/src/routes/citations.ts:72
router.post(
  "/generate-queries",
  requireStarterOrHigher,
  usageGate,
  incrementUsage,
  generateTestQueries,
);
```

### Analysis

- Endpoint requires `Starter` tier minimum
- User is on `Observer` (free) tier
- 403 response is **correct behavior**
- No fix needed - this is working as designed

### Recommendation

- ✅ No action required
- Client should handle 403 gracefully and show upgrade prompt
- Consider adding telemetry to track how often Observer users hit this endpoint

---

## 2. `/api/features/notifications` - 401 Unauthorized

### Status

**EXPECTED BEHAVIOR** - Authentication required

### Evidence

```typescript
// server/src/routes/featureRoutes.ts:640-650
router.get('/notifications', async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({
        success: false,
        error: 'Not authenticated. Please log in.',
        code: 'UNAUTHENTICATED',
      });
    }
```

### Analysis

- Endpoint requires authentication
- User session expired or not logged in
- 401 response is **correct behavior**
- No fix needed

### Recommendation

- ✅ No action required
- Client should redirect to login on 401
- Consider implementing automatic token refresh before request

---

## 3. `/api/user/refresh` - 401 Unauthorized

### Status

**EXPECTED BEHAVIOR** - No refresh token

### Evidence

```typescript
// server/src/routes/authRoutes.ts:625-630
router.post('/refresh', async (req, res) => {
  try {
    const rawRefresh = getRefreshCookieToken(req);
    if (!rawRefresh) return res.status(401).json({ error: 'No refresh token' });
```

### Analysis

- Endpoint requires valid refresh token cookie
- No refresh token present (expired or cleared)
- 401 response is **correct behavior**
- No fix needed

### Recommendation

- ✅ No action required
- Client should clear session and redirect to login
- Consider implementing silent token refresh on app load

---

## 4. `/api/auth/login` - 500 Internal Server Error 🚨

### Status

**CRITICAL BUG** - Database schema mismatch

### Root Cause

The `recoverTierFromPayments` function queries a `tier` column that **does not exist** in the `payments` table.

### Evidence

**Code that fails** (`server/src/services/entitlementGuard.ts:80-85`):

```typescript
const paymentRow = await pool.query(
  `SELECT tier FROM payments
   WHERE user_id = $1
     AND status = 'completed'
     AND tier NOT IN ('observer', 'free', 'scan_pack', 'unknown')
   ORDER BY completed_at DESC NULLS LAST, created_at DESC
   LIMIT 1`,
  [userId],
);
```

**Actual payments table schema** (`server/src/services/postgresql.ts:7020-7035`):

```sql
CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stripe_customer_id VARCHAR(255),
  stripe_subscription_id VARCHAR(255),
  plan VARCHAR(50),                    -- ✅ Has 'plan' column
  status VARCHAR(50),
  current_period_start TIMESTAMPTZ,
  current_period_end TIMESTAMPTZ,
  last_synced_at TIMESTAMPTZ,
  stripe_last_event_id VARCHAR(255),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
)
-- ❌ NO 'tier' COLUMN
-- ❌ NO 'completed_at' COLUMN
```

### Error Flow

1. User submits login credentials
2. `login` controller validates credentials successfully
3. `enforceEffectiveTier(user)` is called (line 548 in authControllerFixed.ts)
4. `resolveEffectiveTier(user)` is called
5. User is on Observer tier, so `recoverTierFromPayments(userId)` is called
6. Query `SELECT tier FROM payments WHERE ...` **fails** with:
   ```
   error: column "tier" does not exist
   ```
7. Error bubbles up to login controller catch block
8. Login returns 500 "Server error during login"

### Impact

- **ALL Observer tier users cannot log in**
- Login is completely broken for free users
- Paid users may also be affected if they hit the recovery path
- Production is down for new user signups

### Verification

**Search for `tier` column in payments table**:

```bash
$ grep "ALTER TABLE payments ADD COLUMN IF NOT EXISTS tier" server/src/**/*.ts
# No results found
```

**Search for `completed_at` column in payments table**:

```bash
$ grep "ALTER TABLE payments ADD COLUMN IF NOT EXISTS completed_at" server/src/**/*.ts
# No results found
```

### Recommended Fix

**Option 1: Add missing columns to payments table** (RECOMMENDED)

Add migration to create the missing columns:

```sql
-- server/src/services/postgresql.ts (add to migration block)
ALTER TABLE payments ADD COLUMN IF NOT EXISTS tier VARCHAR(40);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
```

**Option 2: Fix the query to use existing columns**

Update `recoverTierFromPayments` to use the `plan` column instead of `tier`:

```typescript
// server/src/services/entitlementGuard.ts:80-85
const paymentRow = await pool.query(
  `SELECT plan FROM payments
   WHERE user_id = $1
     AND status = 'completed'
     AND plan NOT IN ('observer', 'free', 'scan_pack', 'unknown')
   ORDER BY created_at DESC
   LIMIT 1`,
  [userId],
);

// Then map plan → tier
const planToTier: Record<string, CanonicalTier> = {
  starter: "starter",
  alignment: "alignment",
  signal: "signal",
  agency: "agency",
};
const recoveredTier = planToTier[paymentRow.rows[0]?.plan];
```

**Option 3: Add error handling to prevent 500**

Wrap the query in try/catch to prevent login failure:

```typescript
async function recoverTierFromPayments(
  userId: string,
): Promise<CanonicalTier | null> {
  try {
    const pool = getPool();
    const paymentRow = await pool.query(`SELECT tier FROM payments WHERE ...`, [
      userId,
    ]);
    // ... existing logic
  } catch (err) {
    console.error("[EntitlementGuard] recoverTierFromPayments failed:", err);
    return null; // Fail gracefully, don't block login
  }
}
```

### Recommended Action

**Option 1 + Option 3** - Add the missing columns AND add error handling for defense-in-depth.

---

## 5. Additional Issues Found

### Issue: `completed_at` column also missing

The query also references `completed_at DESC NULLS LAST` but this column doesn't exist in the payments table.

**Evidence**:

```typescript
// server/src/services/entitlementGuard.ts:84
ORDER BY completed_at DESC NULLS LAST, created_at DESC
```

**Actual schema**: No `completed_at` column, only `created_at` and `updated_at`.

### Issue: `hasConfirmedStripePayment` may also fail

The function queries `stripe_subscription_id` which exists, but the logic may have edge cases.

**Evidence**:

```typescript
// server/src/services/entitlementGuard.ts:44-65
async function hasConfirmedStripePayment(userId: string): Promise<boolean> {
  const pool = getPool();
  const userResult = await pool.query(
    `SELECT stripe_subscription_id FROM users WHERE id = $1`,
    [userId],
  );
  if (userResult.rows[0]?.stripe_subscription_id) return true;

  const paymentResult = await pool.query(
    `SELECT EXISTS (
       SELECT 1
       FROM payments
       WHERE user_id = $1
         AND status = 'completed'
     ) AS has_paid`,
    [userId],
  );
  return paymentResult.rows[0]?.has_paid === true;
}
```

This query should work since it only references existing columns.

---

## 6. Verification Queries

### Check if payments table has tier column

```sql
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'payments'
  AND column_name IN ('tier', 'completed_at', 'plan', 'status');
```

### Check for failed login attempts

```sql
SELECT
  COUNT(*) as total_logins,
  COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '1 hour') as recent_logins,
  COUNT(*) FILTER (WHERE error_message LIKE '%tier%') as tier_errors
FROM audit_logs
WHERE action = 'login'
  AND created_at > NOW() - INTERVAL '24 hours';
```

### Check current user tiers

```sql
SELECT tier, COUNT(*) as user_count
FROM users
GROUP BY tier
ORDER BY user_count DESC;
```

---

## 7. Deployment Impact

### Immediate Impact

- 🚨 **CRITICAL**: All Observer tier users cannot log in
- 🚨 **CRITICAL**: New user signups are blocked
- ⚠️ Paid users may be affected if they hit tier recovery path

### Affected Endpoints

- `POST /api/auth/login` - Returns 500 for Observer users
- `POST /api/auth/signin` - Same as login (alias)
- Any endpoint that calls `enforceEffectiveTier()` for Observer users

### Unaffected Endpoints

- `POST /api/citations/generate-queries` - Working correctly (403 is expected)
- `GET /api/features/notifications` - Working correctly (401 is expected)
- `POST /api/user/refresh` - Working correctly (401 is expected)

---

## 8. Recommended Actions

### Immediate (P0 - Blocking)

1. **Add missing columns to payments table**

   ```sql
   ALTER TABLE payments ADD COLUMN IF NOT EXISTS tier VARCHAR(40);
   ALTER TABLE payments ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
   ```

2. **Add error handling to `recoverTierFromPayments`**
   - Wrap query in try/catch
   - Log errors but don't fail login
   - Return null on error (graceful degradation)

3. **Deploy fix immediately**
   - This is blocking all Observer user logins
   - Should be hotfix deployed within hours

### Short-term (P1 - High Priority)

4. **Add database migration system**
   - Current schema is defined inline in `postgresql.ts`
   - No proper migration tracking
   - Risk of schema drift between environments

5. **Add integration tests for login flow**
   - Test all tier paths (Observer, Starter, Alignment, Signal, Agency)
   - Test error scenarios (missing columns, DB unavailable)
   - Prevent regression of this bug

6. **Add monitoring for 500 errors**
   - Alert on spike in 500 responses
   - Track which endpoints are failing
   - Include error details in alerts

### Long-term (P2 - Technical Debt)

7. **Refactor entitlement system**
   - Separate tier resolution from payment verification
   - Add caching to reduce DB queries
   - Implement circuit breaker for payment service

8. **Add schema validation**
   - Verify table schema matches code expectations on startup
   - Fail fast if schema mismatch detected
   - Provide clear error messages

---

## 9. Conclusion

The browser console errors show **3 expected behaviors** (403, 401, 401) and **1 critical bug** (500 on login).

**The 500 error is caused by a database schema mismatch** - the code queries `tier` and `completed_at` columns that don't exist in the `payments` table. This blocks all Observer tier users from logging in.

**Immediate action required**: Add the missing columns to the `payments` table and deploy the fix. This is a P0 blocker for production.

**Root cause**: Lack of database migration system led to schema drift between code expectations and actual database state.
