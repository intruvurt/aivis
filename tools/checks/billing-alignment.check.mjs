import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runBillingAlignmentCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "evidence-credit-plan-alignment",
      ["server/src/tests/evidenceCreditPlanAlignment.test.ts"],
      root,
      "Fix Stripe plan drift so evidenceCreditLimit always matches auditLimit for paid tiers.",
    ),
  );

  return aggregateChecks("Billing Alignment", checks);
}
