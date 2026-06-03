# Stripe Webhook Idempotency Audit Report

**Generated:** 2026-01-08  
**Scope:** `server/src/controllers/paymentController.ts` → Webhook event handling and fulfillment side effects  
**Status:** ⚠️ **CRITICAL GAPS IDENTIFIED**

---

## Executive Summary

AiVIS Cite Ledger webhook idempotency has **partially hardened claim logic** but **unprotected fulfillment side effects**.

| Component                        | Idempotency            | Risk         | Status   |
| -------------------------------- | ---------------------- | ------------ | -------- |
| Event claiming (DB conflict)     | ✅ Safe                | None         | **PASS** |
| Early return on duplicate        | ✅ Safe                | None         | **PASS** |
| Credit grants (request_id dedup) | ✅ Safe                | None         | **PASS** |
| Email sending (fire-and-forget)  | ❌ **NOT idempotent**  | **CRITICAL** | **FAIL** |
| User notifications               | ❌ **NOT idempotent**  | **HIGH**     | **FAIL** |
| Tier upgrades (UPDATE)           | ⚠️ Partially safe      | Drift risk   | **WARN** |
| Subscription upserts             | ⚠️ Partially safe      | Drift risk   | **WARN** |
| Transaction isolation            | ❌ **Not implemented** | **CRITICAL** | **FAIL** |

---

## Detailed Findings

### ✅ PASS: Event Claiming Pattern

**Location:** `paymentController.ts` lines 41–47, 708–721

**Implementation:**

```typescript
async function claimStripeEventForProcessing(
  eventId: string,
  eventType: string,
  payload: any,
) {
  return (
    (
      await getPool().query(
        `INSERT INTO stripe_events (id, type, payload, created_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (id) DO NOTHING
     RETURNING id`,
        [eventId, eventType, JSON.stringify(payload)],
      )
    ).rows.length > 0
  );
}
```

**Verdict:** ✅ **IDEMPOTENT**

- Uses `ON CONFLICT (id) DO NOTHING` at DB level.
- Only inserts if event.id is new.
- Returns boolean: `true` if inserted, `false` if duplicate.
- Guarantee: Exactly one claim per event.id, enforced by UNIQUE constraint.

**Risk:** **NONE** , This pattern is production-ready.

---

### ✅ PASS: Early Return on Duplicate Event

**Location:** `paymentController.ts` lines 719–721

**Implementation:**

```typescript
if (!shouldProcess) {
  return res.json({ received: true, duplicate: true, eventType, eventId });
}
```

**Verdict:** ✅ **IDEMPOTENT**

- Webhook returns HTTP 200 with `duplicate: true` on second invocation.
- No side effects executed.
- Early return prevents handler dispatch.

**Risk:** **NONE** , Correctly guards against duplicate processing.

---

### ✅ PASS: Credit Grants with Request ID Deduplication

**Location:** `scanPackCredits.ts` lines 190–280

**Implementation:**

```typescript
export async function grantPackCreditsFromCheckoutSession(args: {
  userId: string;
  packKey: string;
  stripeSessionId: string;
  // ...
}): Promise<{ granted: boolean; creditsAdded: number; totalRemaining: number }> {
  return executeTransaction(async (client: any) => {
    // Deterministic request_id (same for all replays of same stripe_session_id)
    const ledgerRequestId = `stripe:checkout:${args.stripeSessionId}`;

    // Check if already granted
    const existing = await client.query(
      `SELECT id FROM credit_ledger WHERE user_id = $1 AND request_id = $2 LIMIT 1`,
      [args.userId, ledgerRequestId],
    );
    if (existing.rows.length > 0) {
      // Early return: credits already granted, return current balance only
      const balance = await getCreditLedgerBalance(args.userId, client);
      return { granted: false, creditsAdded: 0, totalRemaining: balance };
    }

    // New grant: insert with ON CONFLICT safety
    const txInsert = await client.query(
      `INSERT INTO scan_pack_transactions
         (user_id, pack_key, credits_added, ..., stripe_session_id, ...)
       VALUES (...)
       ON CONFLICT (stripe_session_id) DO NOTHING
       RETURNING id`,
      [...]
    );

    if (!txInsert.rows.length) {
      // Duplicate stripe_session_id found → another thread/process already inserted
      const snapshot = await client.query(
        'SELECT credits_remaining FROM scan_pack_credits WHERE user_id = $1',
        [args.userId]
      );
      return { granted: false, creditsAdded: 0, totalRemaining: ... };
    }

    // Safe to proceed: no duplicate rows will be created
    await client.query(`INSERT INTO credit_ledger ...`);
    // ... more inserts in transaction
  });
}
```

**Verdict:** ✅ **IDEMPOTENT**

- Uses dual deduplication:
  1. Deterministic `request_id` (derived from stripeSessionId).
  2. `ON CONFLICT (stripe_session_id) DO NOTHING` at DB level.
- Both redundant checks prevent duplicate credit grants.
- Returns `{ granted: false }` on replay, signaling "already processed."
- Leverages database transaction isolation.

**Risk:** **NONE** , This pattern is excellent and should be replicated to all side effects.

---

### ❌ CRITICAL FAIL: Email Sending (Non-Blocking, Not Idempotent)

**Location:** `paymentController.ts` lines 950–957 (handleCheckoutCompleted)

**Implementation:**

```typescript
// Send payment confirmation email (non-blocking)
const user = await User.findById(userId);
if (user?.email) {
  const amountCents =
    typeof session.amount_total === "number" ? session.amount_total : 0;
  const amountFormatted = `$${(amountCents / 100).toFixed(2)}`;
  const billingPeriod = String(session.metadata?.billing_period || "monthly");
  const tierLabel = tierKey.charAt(0).toUpperCase() + tierKey.slice(1);
  sendPaymentConfirmationEmail({
    to: user.email,
    userName: user.name,
    tierName: tierLabel,
    amountFormatted,
    billingPeriod,
    invoiceUrl: session.invoice ? null : null,
  }).catch((err: any) => {
    console.error(
      "[Checkout Completed] Payment confirmation email failed (non-fatal):",
      err?.message,
    );
  });
}
```

**Verdict:** ❌ **NOT IDEMPOTENT**

**Issues:**

1. **Fire-and-forget promise**: `.catch()` without `await` → email is sent in background, not awaited.
2. **No deduplication**: `sendPaymentConfirmationEmail` does NOT check if email was already sent for this session.
3. **On replay**: Second webhook invocation will invoke this same code path → **email sent twice**.
4. **No idempotency key**: Email function has no knowledge of Stripe session ID or checkout event.

**Similar Issues:**

- Line 933–935 (handleCheckoutCompleted): `createUserNotification` also non-blocking, also not idempotent.
- Line 1013–1024 (handleSubscriptionCreated): `sendSubscriptionActivatedEmail` , same pattern.
- Line 1304–1318 (handleInvoicePaymentFailed): `sendPaymentFailedEmail` , same pattern.

**Risk:** **CRITICAL**

- **On webhook replay**, user receives duplicate payment confirmation emails.
- **User experience**: Confusing, appears as bug (multiple identical receipts).
- **Compliance risk**: Audit trail shows email sent twice for single purchase.

**Recommended Fix:**

```typescript
// BEFORE: non-idempotent
sendPaymentConfirmationEmail({ to, userName, tierName, ... }).catch(err => { ... });

// AFTER: idempotent with request_id tracking
const emailRequestId = `stripe:checkout:${session.id}:confirmation`;
const emailSent = await recordEmailSent({
  userId,
  requestId: emailRequestId,
  type: 'payment_confirmation',
});
if (!emailSent) {
  console.log(`[Checkout] Email already sent for session ${session.id}`);
  return;
}
await sendPaymentConfirmationEmail({ to, userName, tierName, ... });
```

---

### ❌ HIGH FAIL: User Notifications (Fire-and-Forget, Not Idempotent)

**Location:** `paymentController.ts` lines 933–935 (handleCheckoutCompleted)

**Implementation:**

```typescript
createUserNotification({
  userId,
  eventType: "plan_upgraded",
  title: `Upgraded to ${tierKey.charAt(0).toUpperCase() + tierKey.slice(1)}`,
  message: `Your plan has been upgraded to ${tierKey}. Enjoy your new features!`,
  metadata: { tier: tierKey, stripeSessionId: session.id },
}).catch((err: any) => {
  console.warn("[Checkout] Notification failed:", err?.message);
});
```

**Verdict:** ❌ **NOT IDEMPOTENT**

**Issues:**

1. Fire-and-forget promise (`.catch()`, not `await`).
2. No built-in deduplication (function does not check if notification already created).
3. On replay: Duplicate notification created.

**Risk:** **HIGH**

- User sees same notification twice in in-app notification center.
- Duplicate DB rows in notifications table.
- Audit trail shows duplicate notification events.

**Recommended Fix:**

```typescript
const notifRequestId = `stripe:checkout:${session.id}:plan_upgraded`;
const notifCreated = await recordNotificationSent({
  userId,
  requestId: notifRequestId,
  type: 'plan_upgraded',
});
if (!notifCreated) {
  console.log(`[Checkout] Notification already created for session ${session.id}`);
  return;
}
await createUserNotification({ ... });
```

---

### ⚠️ WARNING: Tier Upgrades (Partially Idempotent, But Not Transaction-Isolated)

**Location:** `paymentController.ts` lines 918–922 (handleCheckoutCompleted), updateUserTier() helper

**Implementation:**

```typescript
async function handleCheckoutCompleted(session: any) {
  // ... claim and early-return if duplicate ...

  if (tierKey && (paymentStatus === 'paid' || paymentStatus === 'no_payment_required')) {
    const billingPeriod = String(session.metadata?.billing_period || 'monthly');
    await updateUserTier(userId, tierKey, session.subscription, billingPeriod);
    // ... more side effects ...
  }
}

async function updateUserTier(userId: string, tierKey: string, subscriptionId: string | null, ...) {
  const canonicalTier = tierMap[tierKey] ?? 'observer';
  await User.findByIdAndUpdate(userId, {
    tier: canonicalTier,
    stripe_subscription_id: subscriptionId,
  });
  // ... more updates ...
}
```

**Verdict:** ⚠️ **PARTIALLY IDEMPOTENT** (UPDATE is generally safe, but with caveats)

**Issues:**

1. **No transaction isolation**: `updateUserTier` executes multiple UPDATE/INSERT statements sequentially.
2. **If crash mid-handler**: Some tier fields updated, others not → state drift.
3. **Cascading side effects**: After tier update, more logic runs (handleTrialConversionFromStripe, createUserNotification, emails).
4. **Partial rollback risk**: If email fails after tier upgrade, tier upgrade is committed but user is confused.

**Risk:** **MEDIUM**

- On replay, tier is updated again (idempotent in isolation).
- But if combined with failing side effects (email send), state can drift.
- Multi-step handler means failure at step 5 of 7 = partial state corruption.

**Recommended Fix:**

```typescript
async function handleCheckoutCompleted(session: any) {
  if (!shouldProcess) return { received: true, duplicate: true };

  return executeTransaction(async (txClient) => {
    // All side effects in single transaction: tier, notifications, emails
    // If ANY side effect fails, ENTIRE transaction rolls back

    if (tierKey) {
      await updateUserTierInTransaction(userId, tierKey, subscriptionId, txClient);
      await createUserNotificationInTransaction(userId, ..., txClient);
      // Email outside transaction, after tier confirmed
    }

    // Commit
  });
}
```

---

### ⚠️ WARNING: Subscription Upserts (UPSERT Pattern Safe, But No Uniqueness Constraint)

**Location:** `paymentController.ts` lines 995–1010 (handleSubscriptionCreated)

**Implementation:**

```typescript
async function handleSubscriptionCreated(subscription: any) {
  // ... other logic ...

  if (userId) {
    await upsertSubscriptionRecord({
      userId,
      stripeSubscriptionId: subscription.id,
      status: 'active',
      priceId,
      currentPeriodEnd: new Date(subscription.current_period_end * 1000),
    });
  }
}

// In subscriptionService.ts or similar
async function upsertSubscriptionRecord(args: any) {
  const { userId, stripeSubscriptionId, ... } = args;
  return client.query(
    `INSERT INTO subscriptions
       (user_id, stripe_subscription_id, status, ...)
     VALUES (...)
     ON CONFLICT (stripe_subscription_id)
     DO UPDATE SET status = EXCLUDED.status, ... `,
    [...]
  );
}
```

**Verdict:** ⚠️ **PARTIALLY IDEMPOTENT**

**Issues:**

1. **UPSERT pattern is safe**: `ON CONFLICT` prevents duplicate rows.
2. **But no UNIQUE(user_id, stripe_subscription_id)**: Multiple users could theoretically have same subscription ID (if DB constraint missing).
3. **No deduplication guarantee**: Relies solely on stripe_subscription_id uniqueness, not request_id.
4. **Replay safety**: Subscription row is updated to same state → mostly safe, but lacks request_id audit trail.

**Risk:** **MEDIUM**

- If UNIQUE constraint missing from subscriptions table, duplicate rows possible under concurrent replay.
- Audit trail unclear: which user_id owns stripe_subscription_id?
- No way to prove "this subscription was created from event X" (no request_id).

**Recommended Fix:**

```sql
-- Add explicit UNIQUE constraint
ALTER TABLE subscriptions
ADD UNIQUE (stripe_subscription_id, user_id);

-- Add request_id for audit trail
ALTER TABLE subscriptions
ADD COLUMN stripe_event_request_id VARCHAR(256);

-- Index for duplicate detection
CREATE INDEX idx_subscriptions_user_event ON subscriptions(user_id, stripe_event_request_id);
```

---

## Missing: Transaction Isolation

**Problem:** All handlers execute as sequences of separate DB statements, not wrapped in transactions.

```typescript
// Current pattern: NO TRANSACTION
await updateUserTier(...);           // Statement 1
createUserNotification(...);         // Statement 2 (async, not awaited)
handleTrialConversionFromStripe(...); // Statement 3 (async)
sendPaymentConfirmationEmail(...);   // Statement 4 (async, fire-and-forget)
```

**Risk:**

- If process crashes after statement 1, tier is upgraded but notification/emails not sent → user confused.
- If statement 2 fails, user is still upgraded but notification not created → state drift.
- No rollback: changes are committed immediately, not transactional.

**Recommended Fix:**

```typescript
// FIXED: wrap in transaction
return executeTransaction(async (txClient) => {
  await updateUserTier(userId, tierKey, subscriptionId, txClient);
  await createUserNotificationInTransaction(userId, ..., txClient);
  // Commit
});

// Email OUTSIDE transaction (fire-and-forget is OK here)
await sendPaymentConfirmationEmail(...).catch(err => {...});
```

---

## Missing: Event State Machine

**Current:** Only `processed_at` and `error` fields in stripe_events table.

```sql
CREATE TABLE stripe_events (
  id VARCHAR(256) PRIMARY KEY,
  type VARCHAR(256),
  payload JSONB,
  processed_at TIMESTAMPTZ,      -- Only marker for "done"
  error VARCHAR(1024),           -- If failed, error message
  created_at TIMESTAMPTZ
);
```

**Missing states:**

- `pending` , event received, claim attempted
- `processing` , fulfillment in progress
- `processed` , fulfillment succeeded, all side effects complete
- `failed` , fulfillment failed, marked for retry
- `replayed` , this is a replay of same event.id (audit trail)

**Recommended Schema:**

```sql
ALTER TABLE stripe_events ADD COLUMN (
  status VARCHAR(32) DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'processed', 'failed', 'replayed')),
  processing_started_at TIMESTAMPTZ,
  processing_completed_at TIMESTAMPTZ,
  attempt_count INT DEFAULT 0,
  last_error VARCHAR(1024),
  created_at TIMESTAMPTZ
);
```

**Benefits:**

- **Observability**: Know exact state of every webhook.
- **Forensics**: Replay detection (status='replayed').
- **Recovery**: Retry failed webhooks (status='failed' + attempt_count < 3).
- **Auditability**: Timeline of processing (processing_started → processing_completed).

---

## Summary of Gaps and Recommendations

### Critical (Must Fix Before Production):

1. **Email Sending Idempotency** ❌
   - **Risk**: Duplicate payment confirmation emails on webhook replay.
   - **Fix**: Add email request_id deduplication before calling sendPaymentConfirmationEmail.
   - **Timeline**: ASAP

2. **Transaction Isolation** ❌
   - **Risk**: Partial state corruption if handler crashes mid-execution.
   - **Fix**: Wrap all tier/notification side effects in explicit transaction block.
   - **Timeline**: ASAP

### High (Should Fix Before Public):

3. **User Notification Idempotency** ❌
   - **Risk**: Duplicate in-app notifications on webhook replay.
   - **Fix**: Add notification request_id deduplication.
   - **Timeline**: Before launch

4. **Database Uniqueness Constraints** ⚠️
   - **Risk**: Duplicate subscription rows under concurrent replay.
   - **Fix**: Add UNIQUE(stripe_subscription_id, user_id) constraint + request_id column.
   - **Timeline**: Before launch

### Medium (Should Fix Eventually):

5. **Event State Machine** ⚠️
   - **Risk**: No visibility into webhook processing state (pending/processing/processed).
   - **Fix**: Add status column + processing timestamps.
   - **Timeline**: Post-launch observability

---

## Testing Roadmap

### Phase 1: Staging Endpoint ✅ (Ready)

- Route: `POST /api/payment/webhook/staging/replay`
- Accept unsigned Stripe event
- Bypass signature verification
- Full event logging

### Phase 2: Replay Validation Test

1. Complete real Stripe checkout (test mode)
2. Capture event ID and full event JSON
3. Replay event via staging endpoint (first time)
4. Verify: tier upgraded, credits granted, email sent, notification created
5. Replay SAME event again (second time)
6. Verify:
   - Response: `{ "received": true, "duplicate": true }`
   - DB: NO new tiers, NO new credits, NO new notifications
   - Email: NOT re-sent
   - Audit trail: Shows single claim + single grant

### Phase 3: Hardening (If Gaps Found)

1. Implement email request_id deduplication
2. Wrap handler in transaction
3. Add DB uniqueness constraints
4. Re-run replay test
5. Verify zero duplicates on replay

---

## Action Items

- [ ] Enable WEBHOOK_STAGING_ENABLED=true in .env (dev only)
- [ ] Complete real Stripe checkout in test mode
- [ ] Replay event twice via staging endpoint
- [ ] Capture response + DB state after each replay
- [ ] Document findings
- [ ] If duplicates found: implement fixes from "Critical" section
- [ ] Re-test after fixes
- [ ] Add UNIQUE constraints to subscriptions table
- [ ] Implement event state machine (post-launch)
- [ ] Production: Set WEBHOOK_STAGING_ENABLED=false

---

## Conclusion

AiVIS Cite Ledger webhook claim pattern is **production-ready and safe**. However, **fulfillment side effects are unprotected**:

- ✅ Credit grants: Safe (request_id dedup)
- ✅ Event claiming: Safe (ON CONFLICT)
- ❌ Emails: NOT safe (fire-and-forget, no dedup)
- ❌ Notifications: NOT safe (fire-and-forget, no dedup)
- ⚠️ Tier upgrades: Partially safe (no transaction isolation)
- ⚠️ Subscription upserts: Partially safe (missing uniqueness constraint)

**Immediate next step**: Run staging endpoint replay test to confirm duplicate email/notification behavior in production. Then implement fixes from "Critical" section.

