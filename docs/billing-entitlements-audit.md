# Billing and Entitlements Audit

This audit maps every public pricing-card promise to a server-enforced entitlement. The canonical source of truth is `shared/billing/plans.ts`; pricing API output, checkout price selection, webhook price-to-plan mapping, and workspace feature gates must derive from that contract.

## Feature inventory

| Feature                          |    Promised tier | Actual route/component/service                                                         | Current status                                                               | Required fix                                                                                                                                                                                   | Test coverage added                                                |
| -------------------------------- | ---------------: | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 3 audits/month                   |         Observer | `POST /api/analyze/compiler`, `workspace_usage`, `server/src/services/entitlements.ts` | Implemented and server-gated                                                 | Replaced calendar-only user counter with workspace bucket for compiler audit path; Observer uses calendar-month reset.                                                                         | `server/src/tests/billingPlans.test.ts` verifies limit contract.   |
| All 10 dimension scores (avs-v3) |         Observer | Pricing API + analysis result projection                                               | Implemented/runnable                                                         | Preserved as free feature in canonical plan config.                                                                                                                                            | Billing plan contract test.                                        |
| Composite CITE LEDGER score      |         Observer | Analysis result projection                                                             | Implemented/runnable                                                         | Preserved as free feature in canonical plan config.                                                                                                                                            | Billing plan contract test.                                        |
| BRAG evidence IDs locked         |         Observer | Citation/evidence routes and pricing UI                                                | Partially implemented; previous copy implied free evidence IDs               | Canonical config locks Observer and gates citation evidence via `bragEvidenceIds`. Pricing schema copy corrected.                                                                              | Billing plan contract test.                                        |
| Competitor analysis locked       | Observer/Starter | `/api/competitors/*`                                                                   | Previously tier-gated by `meetsMinimumTier`; not canonical entitlement-aware | Replaced route guard with canonical `competitorRetrievalAnalysis` / `competitorAnalysis` entitlement check.                                                                                    | Billing plan contract test.                                        |
| Prioritized fix packs locked     |         Observer | Fix-pack/fix recommendation surfaces                                                   | Partially implemented; inconsistent plan naming                              | Canonical config locks Observer and unlocks `priorityFixPacks` at Alignment.                                                                                                                   | Billing plan contract test.                                        |
| 30 audits/month                  |          Starter | `workspace_usage` + entitlement service                                                | Implemented in config and audit gate path                                    | Set Starter audit limit to 30 in canonical config.                                                                                                                                             | Billing plan contract test.                                        |
| Full BRAG evidence IDs           |          Starter | `/api/citations/test*`, evidence result surfaces                                       | Implemented and server-gated                                                 | Starter+ citation test routes now require `bragEvidenceIds`.                                                                                                                                   | Billing plan contract test.                                        |
| Priority-ranked findings         |          Starter | Analysis findings projection                                                           | Partially implemented in analysis output                                     | Canonical config marks as Starter+; pricing API exposes only canonical promise.                                                                                                                | Billing plan contract test.                                        |
| Fix recommendations              |          Starter | Analysis recommendations                                                               | Implemented/runnable                                                         | Canonical config marks as Starter+.                                                                                                                                                            | Billing plan contract test.                                        |
| Multi-model validation locked    |          Starter | Triple-check/citation routes                                                           | Previously stale tier gates                                                  | Canonical config keeps `multiModelValidation` false for Starter.                                                                                                                               | Billing plan contract test.                                        |
| GitHub PR generation locked      |   Starter/Signal | Score Fix/autofix routes and pricing UI                                                | Partially implemented; copy previously over-promised in Signal/Score Fix     | Canonical config locks generic `githubPrGeneration`; only Score Fix unlocks `githubAutofixPr`.                                                                                                 | Billing plan contract test.                                        |
| 100 audits/month                 |        Alignment | `workspace_usage` + entitlement service                                                | Implemented in config and audit gate path                                    | Set Alignment audit limit to 100.                                                                                                                                                              | Billing plan contract test.                                        |
| Competitor retrieval analysis    |        Alignment | `/api/competitors/*`, citation competitor share endpoints                              | Implemented and entitlement-gated                                            | Canonical route guard added.                                                                                                                                                                   | Billing plan contract test.                                        |
| Historical score tracking        |        Alignment | `/api/analytics`, citation trend routes                                                | Backend exists; route coverage is mixed                                      | Canonical entitlement added; future historical routes should call `historicalScoreTracking`.                                                                                                   | Billing plan contract test.                                        |
| Priority fix packs               |        Alignment | Fix-pack generation services/routes                                                    | Partially implemented                                                        | Canonical entitlement added; fix-pack generation routes should require `priorityFixPacks`.                                                                                                     | Billing plan contract test.                                        |
| Triple-Check consensus locked    |        Alignment | Triple-check scoring library and Signal routes                                         | Implemented as Signal-only                                                   | Canonical config keeps Alignment false.                                                                                                                                                        | Billing plan contract test.                                        |
| 14-day trial                     |        Alignment | Stripe checkout session builder                                                        | Previously applied to Signal                                                 | Moved trial period to Alignment checkout only.                                                                                                                                                 | Billing plan contract test covers config.                          |
| 400 audits/month                 |           Signal | `workspace_usage` + entitlement service                                                | Implemented in config and audit gate path                                    | Set Signal audit limit to 400.                                                                                                                                                                 | Billing plan contract test.                                        |
| Full Triple-Check, 3 models      |           Signal | `server/src/lib/scoring/tripleCheck.ts`, citation advanced routes                      | Implemented/runnable                                                         | Canonical `tripleCheckPipeline` gate exposed.                                                                                                                                                  | Billing plan contract test.                                        |
| Multi-model consensus            |           Signal | Triple-check/multi-model result paths                                                  | Implemented/runnable                                                         | Canonical `multiModelConsensus` gate exposed.                                                                                                                                                  | Billing plan contract test.                                        |
| White-label reports              |           Signal | Report/export UI and backend export paths                                              | Backend support exists; route gates should use `whiteLabelReports`           | Canonical entitlement added.                                                                                                                                                                   | Billing plan contract test.                                        |
| API access                       |           Signal | `/api/v1/*`, API key service                                                           | Implemented and server-gated                                                 | API key validation and OAuth API entry now call canonical `apiAccess` entitlements instead of trusting only cached user tier.                                                                  | Billing plan contract test + API service gate.                     |
| Score Fix one-time purchase      |        Score Fix | Stripe checkout + `one_time_purchases`                                                 | Previously treated like tier/credits in multiple places                      | Added one-time purchase entitlement with 30-day expiry window.                                                                                                                                 | Billing plan contract test + fixture.                              |
| Single-URL deep audit            |        Score Fix | Score Fix/autofix workflow                                                             | Partially implemented                                                        | Canonical Score Fix entitlement added.                                                                                                                                                         | Billing plan contract test.                                        |
| GitHub Autofix PR                |        Score Fix | `/api/auto-score-fix/*`, `/api/scorefix/*`, GitHub app/autofix components              | Implemented and server-gated                                                 | Score Fix and Auto Score Fix routes now require canonical `githubAutofixPr` or `githubPrGeneration` entitlements, so a one-time purchase unlocks the workflow without relying on `users.tier`. | Billing plan contract test.                                        |
| Schema patch files               |        Score Fix | `/api/schema-generator/generate`, schema fix artifact paths                            | Implemented and server-gated for patch generation                            | Schema generator route now requires workspace context and canonical `schemaPatchFiles` entitlement.                                                                                            | Billing plan contract test.                                        |
| 30-day re-audit included         |        Score Fix | `one_time_purchases.expires_at`, entitlement service                                   | Implemented                                                                  | Score Fix creates 30-day entitlement window, separate from recurring subscription.                                                                                                             | Billing plan contract test.                                        |
| Stripe checkout price selection  |       Paid tiers | `POST /api/payment/checkout`                                                           | Repaired                                                                     | Accepts `planKey` + `interval`, validates canonical config, uses env-backed price IDs.                                                                                                         | Billing plan contract test verifies price mapping when env exists. |
| Stripe webhook activation        |       Paid tiers | `POST /api/payment/webhook`                                                            | Repaired                                                                     | Webhook maps Stripe price ID back to plan; metadata is stored but not trusted for tier choice when a price ID is available.                                                                    | Existing webhook replay test + fixture.                            |
| Monthly/yearly usage reset       |       Paid tiers | `workspace_usage`, `deriveUsagePeriod()`                                               | Implemented                                                                  | Monthly subscriptions use Stripe periods; yearly subscriptions receive monthly buckets because public pricing says audits/month.                                                               | Billing plan contract test.                                        |

## Reset policy

- Observer resets on the first day of each UTC calendar month.
- Monthly paid subscriptions reset from Stripe `current_period_start` to `current_period_end`.
- Yearly paid subscriptions receive monthly usage buckets inside the annual Stripe period because the pricing promise is audits per month.
- Score Fix is not recurring. It creates a one-time entitlement for one deep audit plus re-audit access until `purchased_at + 30 days`.

## Remaining follow-up risks

- Some legacy routes still use older tier helpers. New billing-sensitive routes should use `requireBillingFeature`, `requireAnyBillingFeature`, `billingUsageGate`, and `consumeBillingAuditUsage`.
- White-label export endpoints should call `whiteLabelReports` if additional export surfaces are added beyond the existing report paths.
- Score Fix is intentionally scoped as one deep audit plus the 30-day re-audit window; scan-pack credit marketing must not describe it as a recurring audit allowance.

## Live deployment status (2026-05-31)

Verified against production logs after PR #238 merged. The canonical system above is
correct, but was **dormant on the live database** for schema reasons. Fixes applied:

- **Root cause, missing schema (FIXED via inline patch 042 in `postgresql.ts`):**
  `services/entitlements.ts` depends on `workspace_usage` and `one_time_purchases`,
  and on extended `subscriptions` columns (`workspace_id`, `plan_key`,
  `billing_interval`, `current_period_start`, `cancel_at_period_end`, `trial_end`,
  `stripe_customer_id`, `stripe_price_id`). The two tables were never created in any
  migration, and the `subscriptions` `ALTER`s lived in the bootstrap batch that the
  "already initialized" short-circuit skips on restored DBs. Result:
  `getWorkspaceEntitlements()` threw and every workspace silently fell back to
  `observer`, so the new gates were only safe to wire on two routes. Patch 042 creates
  the tables + columns idempotently (hash-gated, per-statement non-fatal). The Stripe
  webhook (`upsertSubscriptionRecordTransactional`) already populates all the new
  columns via `findPlanByStripePriceId`, so once the schema exists the path is live.

- **Pricing drift (FIXED in `@aivis/shared-types`):** `CLIENT_TIER_LIMITS` was a hardcoded
  object that leaked the _price_ into the _audit count_, Starter `15`, Alignment `60`,
  Signal `200`. Corrected to `PRICING`-aligned `30 / 100 / 400`. (`TIER_LIMITS`, the
  enforcement object, was already correct.)

- **Observer public share links (PRODUCT DECISION, kept free):** `hasShareableLink`
  is intentionally `true` for Observer as a viral/growth lever. The contract test now
  asserts `true` and the Observer pricing card lists "Public share links" so the
  promise is explicit. (Viewing a shared report is always public; only _generation_
  was in question.)

- **Billing reconciliation false-positive (OPERATIONAL, not code):** the 6-account
  "critical 100% gap" alarm is comped/founder/beta accounts with paid tiers but no
  Stripe linkage. `reconcileEntitlementBilling` already checks
  `subscriptions ∪ payments ∪ users.stripe_subscription_id` and excludes the elevated
  allowlist + active trials. Resolution: add those emails to
  `ELEVATED_TIER_ALLOWLIST_EMAILS`.

- **GAP-1 (RESOLVED, ledger unified, not ripped out):** Investigation showed
  `usage_daily` is not a "legacy path" but the platform's load-bearing usage ledger
  (read in ~10 places: `featureRoutes /status`, `authRoutes` history, `quotaEnforcement`,
  `milestoneService`, payment display). Retiring it would be a large, high-risk refactor.
  Worse, the new system had a latent bug: `/api/analyze` writes `usage_daily` but the
  entitlement service counted from the never-written `workspace_usage` bucket, so the
  new `billingUsageGate` never actually enforced quota (used was always 0).

  Fix (this change): the canonical entitlement service now derives `usedAudits` from
  **`usage_daily`** (the one real ledger), scoped to the workspace owner over the
  billing period from `deriveUsagePeriod`, and `consumeAuditUsage` writes the same
  `usage_daily` row that `middleware/incrementUsage` does. `workspace_usage` is kept as
  a best-effort per-period rollup. Net effect: the legacy gate (`/api/analyze`) and the
  canonical gates (`citations`, `competitors`, future routes) now count from **one
  ledger**, no drift, and the new gates actually enforce. No route reorder, no reader
  of `usage_daily` touched, pack-credit + allowlist paths preserved.

  Also: the canonical config was made tier-complete, added the `agency` plan
  (1500 audits, all Signal features + platform extras) and a **`user.tier` fallback** in
  `getWorkspaceEntitlements`/`getBillingPeriod`, so manually-granted / comped / agency
  accounts (no Stripe row) resolve to their real tier instead of silently becoming
  observer. Recurring-tier limits now match across both systems (3/30/100/400/1500).

  Score Fix follow-up resolved in this pass: `plans.scorefix.auditLimit` is fixed at
  `1`, matching the single-URL deep audit promise. The re-audit is represented by
  `one_time_purchases.expires_at = purchased_at + 30 days`, not by recurring monthly
  quota. Score Fix execution routes now check the purchase-backed entitlement rather
  than requiring `users.tier = scorefix`.
