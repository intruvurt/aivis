# SKILL: Stripe Webhook Idempotency & Entitlement Hardening

## Trigger Conditions

Use this skill whenever any agent, worker, or automated pipeline touches:

- Stripe webhook ingestion
- Subscription fulfillment
- Audit credit provisioning
- AI scan quota assignment
- API quota increments
- MCP tool access grants
- Agent execution limit changes
- Usage metering writes
- Billing cycle entitlement resets
- Replay or retry detection

If any of the above are in scope — this skill runs first. No exceptions.

---

## Objective

Prove and enforce idempotent webhook handling under real Stripe retry and replay conditions so that no customer event — regardless of how many times Stripe delivers it — ever results in:

- duplicate credits
- duplicate DB rows
- duplicate entitlement grants
- duplicate emails
- duplicate agent quota increases
- entitlement drift between Stripe state and system state

---

## Core Pattern — Webhook Handler

This is the only acceptable handler shape for AiVIS Cite Ledger webhook processing.

```typescript
import { db } from "@/lib/db";
import Stripe from "stripe";

export async function handleStripeWebhook(req: Request): Promise<Response> {
  // STEP 1 — Verify signature using raw body
  // Never use parsed body. Signature verification requires raw bytes.
  const sig = req.headers.get("stripe-signature");
  const rawBody = await req.text();

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(
      rawBody,
      sig!,
      process.env.STRIPE_WEBHOOK_SECRET!, // server-only, never client
    );
  } catch (err) {
    return new Response("Webhook signature verification failed", {
      status: 400,
    });
  }

  // STEP 2 — Idempotency check BEFORE any processing
  const existing = await db.webhookEvents.findUnique({
    where: { stripeEventId: event.id },
  });

  if (existing) {
    return Response.json({ received: true, duplicate: true }, { status: 200 });
  }

  // STEP 3 — Persist event record BEFORE fulfillment
  // Never do fulfillment first. If the process crashes mid-fulfillment,
  // this record prevents replay from re-running completed work.
  await db.webhookEvents.create({
    data: {
      stripeEventId: event.id,
      type: event.type,
      status: "processing",
      processedAt: new Date(),
    },
  });

  // STEP 4 — Execute fulfillment logic
  try {
    await fulfillEvent(event);

    await db.webhookEvents.update({
      where: { stripeEventId: event.id },
      data: { status: "processed" },
    });
  } catch (err) {
    await db.webhookEvents.update({
      where: { stripeEventId: event.id },
      data: { status: "failed", errorMessage: String(err) },
    });
    // Return 500 so Stripe retries — handler is already idempotent
    return new Response("Fulfillment failed", { status: 500 });
  }

  return Response.json({ received: true }, { status: 200 });
}
```

---

## Event Processing State Machine

Every webhook event must move through this state machine. No skipping states.

```
pending → processing → processed
                    ↘ failed → replayed → processed
```

**State definitions:**

| State        | Meaning                                                     |
| ------------ | ----------------------------------------------------------- |
| `pending`    | Event received, not yet started                             |
| `processing` | Fulfillment in progress                                     |
| `processed`  | Fulfillment complete, idempotency locked                    |
| `failed`     | Fulfillment threw, Stripe will retry                        |
| `replayed`   | Second+ delivery of same event.id, no side effects executed |

This gives observability, forensic traceability, replay recovery, and auditability. Required for enterprise trust.

---

## Required DB Schema

### webhookEvents table

```sql
CREATE TABLE webhook_events (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stripe_event_id   TEXT NOT NULL,
  type              TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'pending',
  error_message     TEXT,
  processed_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT webhook_events_stripe_event_id_unique UNIQUE (stripe_event_id)
);
```

The `UNIQUE(stripe_event_id)` constraint is the hard database-level guard. Even if application-level checks fail under race conditions, the DB prevents duplicate rows at write time.

### entitlements table

```sql
CREATE TABLE entitlements (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES users(id),
  billing_cycle_id  TEXT NOT NULL,
  entitlement_type  TEXT NOT NULL,
  quantity          INTEGER NOT NULL DEFAULT 0,
  source_event_id   TEXT REFERENCES webhook_events(stripe_event_id),
  granted_at        TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT entitlements_unique
    UNIQUE (user_id, billing_cycle_id, entitlement_type)
);
```

The `UNIQUE(user_id, billing_cycle_id, entitlement_type)` constraint stops replay inflation at the DB level. A second delivery of the same billing event cannot create a second entitlement row.

---

## AiVIS Cite Ledger-Specific Idempotency Surface

AiVIS Cite Ledger is not a simple subscription product. Every one of these must be idempotent individually:

| Entitlement              | Risk if not idempotent                                    |
| ------------------------ | --------------------------------------------------------- |
| Audit credits            | Customer gets 2x scans per billing event                  |
| AI scan quota            | Scanner runs twice, costs double compute                  |
| Visibility reports       | Duplicate reports generated and stored                    |
| Agent executions         | Agent fires twice, potentially with side effects          |
| API quota                | External callers get 2x rate limit headroom               |
| MCP tool access          | Tool access granted multiple times, audit trail corrupted |
| Vector compute           | Double embedding generation cost                          |
| Usage-based entitlements | Metering baseline set incorrectly                         |

Each fulfillment path must check its own idempotency against `source_event_id` in addition to the top-level webhook dedup.

---

## Stripe Security Checklist

Every item must be true before the monetization layer is considered production-safe.

```
☐ Webhook signature verified on every request
☐ Raw body used for signature verification — never parsed JSON
☐ No client-side fulfillment of any kind
☐ All quotas enforced server-side only — never frontend counters
☐ Stripe secret keys in server env only — never bundled to client
☐ Portal sessions authenticated before redirect
☐ Usage metering writes are immutable — no client edits
☐ Retries are safe — handler is fully idempotent
☐ Duplicate events return 200 with duplicate: true — no mutations
☐ Failed fulfillment returns 500 — Stripe retries safely
☐ UNIQUE(stripe_event_id) constraint in DB
☐ UNIQUE(user_id, billing_cycle_id, entitlement_type) constraint in DB
☐ Event state machine implemented and persisted
☐ STRIPE_WEBHOOK_SECRET in Railway environment — not in code
```

---

## Staging Validation Flow

Run this exact sequence before every production deploy that touches billing.

```
1. Create a dedicated staging webhook endpoint
  POST /api/payment/webhook/staging/replay

2. Complete one real checkout session on Stripe test mode

3. Capture the Stripe event.id from the dashboard or CLI:
  stripe listen --forward-to localhost:3000/api/payment/webhook

4. Replay the identical signed payload:
   stripe events resend evt_XXXXXXXXXXXXXXXX

5. Verify all of the following show zero change on second delivery:
   - audit credits count unchanged
  - DB stripe_events has only one row for the same event.id
   - entitlements table unchanged
   - no email sent
   - no agent quota changed
   - no API quota changed

6. Expected second response:
   { "received": true, "duplicate": true }

   Any other response shape on replay = fail.
   Any DB mutation on replay = fail.
   Any side effect on replay = fail.
```

---

## Entitlement Drift — The Critical Risk

Entitlement drift means the customer's quota in Stripe does not match the actual quota enforced by AiVIS Cite Ledger systems.

This is the highest-trust-destruction failure mode available to a SaaS platform. It is silent until a customer hits a limit they should not have hit, or exceeds a limit they should not be able to exceed.

**Drift causes:**

- Frontend counter incremented client-side and not reconciled with server
- Webhook replay that incremented quota twice
- Failed fulfillment that left quota in an intermediate state
- Manual DB edit without corresponding Stripe record update
- Race condition between two simultaneous webhook deliveries

**Drift prevention rules:**

```
1. Quotas are always derived from DB entitlements table
   Never from Stripe metadata directly
   Never from frontend state
   Never from localStorage or sessionStorage

2. Quota reads always go through a single authoritative function:
   getUserQuota(userId, entitlementType) → number

3. Quota writes only happen inside webhook fulfillment
   with source_event_id reference

4. Periodic reconciliation job compares Stripe subscription
   state against DB entitlements and alerts on mismatch
```

---

## Agent Quota Enforcement Pattern

Every agent, worker, and API route that consumes quota must use this pattern:

```typescript
async function consumeQuota(
  userId: string,
  entitlementType: string,
  amount: number = 1,
): Promise<{ allowed: boolean; remaining: number }> {
  // Always read from DB — never cache quota server-side
  const entitlement = await db.entitlements.findFirst({
    where: {
      userId,
      entitlementType,
      billingCycleId: getCurrentBillingCycle(userId),
    },
  });

  if (!entitlement || entitlement.quantity < amount) {
    return { allowed: false, remaining: entitlement?.quantity ?? 0 };
  }

  // Atomic decrement — no race conditions
  await db.entitlements.update({
    where: { id: entitlement.id },
    data: { quantity: { decrement: amount } },
  });

  return { allowed: true, remaining: entitlement.quantity - amount };
}
```

Use this at the start of every agent execution, scan initiation, API call, and MCP tool invocation. If `allowed: false` — reject immediately, return 429 with `retry-after` header, do not execute.

---

## WebMCP Agent-to-Agent Quota

When agents call other agents through WebMCP, quota must be enforced at the receiving agent boundary — not the calling agent boundary.

```
Calling Agent → WebMCP Router → Receiving Agent
                                  ↓
                          consumeQuota() called here
                          before any tool execution
```

If quota check fails at receiving agent, the WebMCP router receives a structured refusal:

```json
{
  "error": "QUOTA_EXCEEDED",
  "entitlementType": "agent_executions",
  "remaining": 0,
  "upgradeUrl": "https://aivis.biz/pricing"
}
```

Never let the calling agent assume the receiving agent will enforce limits. Every agent enforces its own quota independently.

---

## Final Verdict Criteria

AiVIS Cite Ledger monetization layer is production-grade when all of the following are true:

```
✓ Signed Stripe events verified on every delivery
✓ Replay-safe idempotency proven under staging test
✓ Quotas enforced server-side at every consumption point
✓ Tenant entitlements isolated per user per billing cycle
✓ Duplicate fulfillment impossible at DB constraint level
✓ Event state machine persisted and observable
✓ Entitlement drift detection running as background job
✓ WebMCP agent calls quota-gated at receiving boundary
✓ All Stripe secrets server-only, never in client bundle
✓ Failed fulfillment retryable without side effects
```

When all ten are true — AiVIS Cite Ledger stops being AI tooling.
It becomes infrastructure.

---

## Files This Skill Touches

```
server/src/controllers/paymentController.ts  → Stripe webhook handler + event claim/update helpers
server/src/routes/paymentRoutes.ts           → raw-body webhook route wiring
server/src/routes/webhookStagingRoutes.ts    → staging replay/status endpoint for idempotency validation
server/src/services/postgresql.ts            → stripe_events bootstrap + schema reconciliation columns
server/src/migrations/024_reconcile_stripe_events.sql
                                           → canonical table reconciliation (stripe_events as runtime source)
server/db/migrations/013_critical_fixes.sql → stripe_webhook_events historical migration context
server/src/services/entitlementGuard.ts      → entitlement/tier enforcement guardrails
server/src/services/controlPlane.ts          → MCP execution envelope checks including idempotency_key
.env / Railway env                           → STRIPE_WEBHOOK_SECRET, STRIPE_WEBHOOK_MODE, WEBHOOK_STAGING_ENABLED
```

---

## Related Skills

- `stripe-portal/SKILL.md` — customer portal session auth
- `rate-limiting/SKILL.md` — API route enforcement
- `agent-quota/SKILL.md` — per-agent execution limits
- `webmcp-routing/SKILL.md` — agent-to-agent quota enforcement
- `gdpr-tables/SKILL.md` — data retention on billing records
