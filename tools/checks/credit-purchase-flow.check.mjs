import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runCreditPurchaseFlowCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "evidence-credit-pack-grant",
      ["server/src/tests/evidenceCreditPackGrant.test.ts"],
      root,
      "Fix Stripe checkout grant flow so Evidence Credit Packs cannot be granted twice for the same purchase.",
    ),
  );

  return aggregateChecks("Credit Purchase Flow", checks);
}
