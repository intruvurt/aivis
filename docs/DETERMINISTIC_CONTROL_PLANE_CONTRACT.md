# Deterministic Control Plane Contract

**Document Version**: 1.0  
**Last Updated**: May 9, 2026  
**Scope**: Auth refresh -> MCP gate -> Stripe entitlement sync -> worker execution  
**Purpose**: Define which boundaries are authoritative, which signals are advisory, and how each stage fails under pressure.

---

## Why This Contract Exists

The production login incident exposed the wrong control boundary.

Cloudflare was being treated as if it owned auth correctness. It does not.

The current edge posture supports that conclusion:

- No auth-specific Cloudflare rules are present in the captured rules overview.
- Managed transforms are generic header settings, not identity or entitlement enforcement.
- Origin behavior must therefore be deterministic on its own, even when the edge is empty, permissive, or noisy.

This contract pins the live enforcement path to server-owned code.

---

## Contract Summary

The control plane is authoritative in this order:

1. Auth refresh proves session continuity.
2. MCP gate proves actor, scope, plan, quota snapshot, and idempotency.
3. Stripe webhook sync proves subscription state and entitlement mutation.
4. Workers execute only after a duplicate-safe claim and trace binding.

If an upstream stage cannot prove authority, downstream stages must not invent state.

---

## Stage 1: Auth Refresh

**Owning path**: [server/src/server.ts](../server/src/server.ts)  
**Cookie/JWT support**: [server/src/lib/authSession.ts](../server/src/lib/authSession.ts), [server/src/lib/utils/jwt.ts](../server/src/lib/utils/jwt.ts)

### Hard gates

- Access token and refresh cookie must both be present.
- Access token and refresh token must both verify successfully.
- `decodedAccess.userId` must equal `decodedRefresh.userId`.
- Session-scoped refresh lock must be acquired before processing.
- Session-scoped refresh rate limit must pass before rotation.
- Refresh `jti` must be marked unused and burned exactly once.
- User must still exist in the database.
- Effective tier is recomputed server-side before issuing the next access token.
- Session cookie rotation happens at the origin, not the client.

### Soft signals

- IP refresh volume is tracked with a soft Redis throttle.
- Response headers expose soft pressure via `X-Auth-Ip-Throttle` and `X-Auth-Ip-Refresh-Count`.
- Request logs emit `X-Trace-Id` for correlation.

### Failure semantics

| Condition                              | Behavior                                                              | Semantics                         |
| -------------------------------------- | --------------------------------------------------------------------- | --------------------------------- |
| Missing access token or refresh cookie | `401`, cookies cleared                                                | Session continuity not proven     |
| Access/refresh user mismatch           | `401`, cookies cleared                                                | Cross-token mismatch, fail closed |
| Refresh lock already held              | `429`, `REFRESH_LOCKED`                                               | Parallel refresh rejected         |
| Min-interval or burst violation        | `429`, `Retry-After`, `REFRESH_TOO_FREQUENT` or `REFRESH_BURST_LIMIT` | Retry storm blocked               |
| Replayed refresh `jti`                 | `401`, cookies cleared, `REFRESH_REPLAY_BLOCKED`                      | Single-use rotation enforced      |
| User not found                         | `401`, cookies cleared                                                | Session no longer authoritative   |
| Success                                | `200`, rotated access token, refreshed cookies                        | Server re-established session     |

### Invariant

Auth refresh is a proof-of-continuity step. It is not a best-effort cache warmup. If continuity cannot be proven, the session is invalidated.

---

## Stage 2: MCP Gate

**Owning path**: [server/src/routes/mcpServer.ts](../server/src/routes/mcpServer.ts)  
**Control primitives**: [server/src/services/controlPlane.ts](../server/src/services/controlPlane.ts)

### Hard gates

- Tool name must exist.
- Caller must hold the tool's required MCP scope.
- Caller tier must satisfy the tool's minimum tier.
- Tier must expose non-zero monthly MCP quota.
- `idempotency_key` is required.
- When strict execution context mode is enabled, `execution_context` must verify all of:
  - `user_id`
  - `plan_id`
  - `quota_snapshot_hash`
  - `entitlement_signature`
- Idempotency claim must be acquired before execution.
- Monthly quota check fails closed if usage cannot be read.
- Quota slot must be reserved before executor dispatch.
- Reservation must commit on success or cancel on failure.

### Soft signals

- `traceId` is bound at route entry and returned via `X-Trace-Id`.
- Audit logging records tool, user, workspace, auth type, IP, and user agent.
- Strict execution context is env-controlled, allowing rollout without removing verification logic.

### Failure semantics

| Condition                         | Behavior                                      | Semantics                         |
| --------------------------------- | --------------------------------------------- | --------------------------------- |
| Unknown tool                      | `404`                                         | No execution surface              |
| Missing scope                     | `403`                                         | Actor not entitled                |
| Tier below minimum                | `403`                                         | Plan not entitled                 |
| No MCP quota for tier             | `403`, `FEATURE_LOCKED`                       | Feature unavailable               |
| Invalid execution context         | `403`, typed MCP context code                 | Client assertion rejected         |
| Missing idempotency key           | `400`, `MCP_IDEMPOTENCY_REQUIRED`             | Duplicate safety absent           |
| Duplicate idempotency in progress | `409`, `MCP_DUPLICATE_IN_PROGRESS`            | Existing execution owns the key   |
| Quota exceeded                    | `429`, `QUOTA_EXCEEDED`                       | Hard monthly cap reached          |
| Quota check failure               | `503`, `QUOTA_CHECK_FAILED`                   | Fail closed on metering ambiguity |
| Success                           | `200`, response cached into idempotency table | Replay returns same payload       |

### Invariant

MCP calls are not trusted because the client says it is paid. They are trusted only when the server can recompute the same entitlement state and bind it to quota plus idempotency.

---

## Stage 3: Stripe Entitlement Sync

**Owning route**: [server/src/routes/paymentRoutes.ts](../server/src/routes/paymentRoutes.ts)  
**Owning handler**: [server/src/controllers/paymentController.ts](../server/src/controllers/paymentController.ts)

### Hard gates

- Stripe webhook endpoint must receive the raw request body.
- `stripe-signature` header must be present.
- Signature must verify against `STRIPE_WEBHOOK_SECRET`.
- Event must pass webhook mode filtering (`all`, `live`, `test`).
- Event id must claim successfully in `stripe_events` before any fulfillment logic runs.
- Subscription and payment mutations happen from webhook handlers, not from optimistic client state.
- User tier updates and Stripe identifiers are persisted from webhook payloads.

### Soft signals

- Connect vs platform scope is logged.
- Event livemode is logged.
- Non-matching webhook mode returns a structured skip instead of mutating state.
- Notifications and email sends are non-fatal side effects after entitlement mutation.

### Failure semantics

| Condition                     | Behavior                         | Semantics                                                        |
| ----------------------------- | -------------------------------- | ---------------------------------------------------------------- |
| Missing webhook secret        | `200` with misconfigured payload | Prevent useless Stripe retries for local server misconfig        |
| Missing signature             | `400`                            | Request rejected before fulfillment                              |
| Invalid signature             | `400`                            | Payload not trusted                                              |
| Webhook mode mismatch         | `200` with `skipped=true`        | Event intentionally ignored                                      |
| Duplicate event id            | `200` with `duplicate=true`      | Replay acknowledged, no second fulfillment                       |
| Handler exception after claim | `200` with logged error          | Stripe retry storm avoided; failure persisted in `stripe_events` |
| Success                       | `200`, event marked processed    | Entitlements synchronized from Stripe authority                  |

### Invariant

Checkout starts billing intent. Webhook completion establishes billing truth.

That means entitlement state is webhook-authoritative, not checkout-authoritative.

---

## Stage 4: Worker Execution

**Owning primitives**: [server/src/services/controlPlane.ts](../server/src/services/controlPlane.ts)  
**Current adopters**: [server/src/workers/fixWorker.ts](../server/src/workers/fixWorker.ts), [server/src/workers/prWorker.ts](../server/src/workers/prWorker.ts), [server/src/workers/trackingWorker.ts](../server/src/workers/trackingWorker.ts)

### Hard gates

- Worker startup requires BullMQ connection; otherwise the worker stays disabled.
- Each job derives a deterministic `dedupeKey` from business identifiers.
- Each job must claim execution before work starts.
- Duplicate jobs in `completed` or `in_progress` state are skipped.
- Optional daily worker cost ceiling fails execution before spend.
- Completed jobs persist a deterministic `resultHash`.
- Failed jobs are explicitly marked failed.

### Soft signals

- Every worker log line carries `traceId`.
- BullMQ per-worker limiter smooths throughput.
- Concurrency is bounded per worker type.

### Failure semantics

| Condition                           | Behavior                         | Semantics                                     |
| ----------------------------------- | -------------------------------- | --------------------------------------------- |
| Redis/BullMQ unavailable at startup | Worker disabled                  | Degrade by non-start, not by unsafe execution |
| Duplicate claimed/completed job     | Skip with trace log              | No double execution                           |
| Daily cost ceiling exceeded         | Throw before processing          | Spend boundary enforced                       |
| Job handler failure                 | Mark failed, rethrow             | Failure visible, dedupe state retained        |
| Success                             | Mark completed with `resultHash` | Execution becomes replay-safe                 |

### Invariant

Workers are allowed to be unavailable. They are not allowed to be ambiguous.

---

## Cross-Cutting Rules

### 1. Server authority wins

- Client auth state is representational.
- MCP execution context is advisory until verified.
- Stripe checkout state is provisional until webhook fulfillment.
- Worker queue presence is not execution proof until claim succeeds.

### 2. Trace continuity is mandatory

- HTTP ingress generates or adopts `X-Trace-Id`.
- MCP route binds trace to idempotency records.
- Workers reuse upstream `traceId` when available.
- Logs are expected to stitch refresh, API gate, webhook, and worker paths across the same failure window.

### 3. Idempotency is stage-local, not global theater

- Refresh rotation uses single-use refresh `jti`.
- MCP uses `(user_id, idempotency_key)`.
- Stripe uses `stripe_events.id`.
- Workers use `(job_type, job_id, dedupe_key)`.

Each stage defends its own replay surface with its own primary key.

### 4. Hard gate vs soft signal rule

Use a hard gate when ambiguity would create false authority, leaked quota, duplicated spend, or invalid entitlement.

Use a soft signal when the system should stay observable without mutating truth:

- IP refresh pressure
- webhook mode mismatch
- notification/email side effects
- worker throughput smoothing

---

## Practical Reading Of The System

The deterministic contract is:

1. Refresh proves the caller still owns a valid session.
2. MCP proves the caller can spend plan-bound execution on a specific tool call.
3. Stripe webhook proves whether plan entitlements should change.
4. Workers prove whether queued background work actually executed once.

If any proof fails, the system must reject, skip, or disable the stage.

It must never guess.
