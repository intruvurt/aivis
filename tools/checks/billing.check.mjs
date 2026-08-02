import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runBillingCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "billing-lifecycle-simulation",
      ["server/src/tests/billingLifecycleSimulation.test.ts"],
      root,
      "Fix Stripe lifecycle transitions, entitlement state, and downgrade handling.",
    ),
  );

  checks.push(
    testCheck(
      "webhook-replay-invariant",
      [
        "server/src/tests/webhook-replay-invariant.test.ts",
        "server/src/tests/paymentWebhookReplay.test.ts",
      ],
      root,
      "Fix webhook idempotency to prevent duplicate subscription, entitlement, or credit writes.",
    ),
  );

  checks.push(
    testCheck(
      "billing-reconciliation",
      [
        "server/src/tests/billingReconciliation.test.ts",
        "server/src/tests/stripeWebhookLedger.test.ts",
      ],
      root,
      "Fix billing reconciliation and webhook ledger consistency paths.",
    ),
  );

  return aggregateChecks("Billing Lifecycle", checks);
}
