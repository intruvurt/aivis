import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runRefundHandlingCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "evidence-credit-refund-lifecycle",
      ["server/src/tests/evidenceCreditLedgerLifecycle.test.ts"],
      root,
      "Fix release and refund handling so failed or refunded evidence extraction cannot leave net phantom charges.",
    ),
  );

  return aggregateChecks("Refund Handling", checks);
}
