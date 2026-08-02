import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runUsageAnalyticsCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "evidence-usage-analytics",
      ["server/src/tests/evidenceRoutes.test.ts"],
      root,
      "Fix customer-facing evidence usage analytics so monthly evidence activity and balances can be attributed and exported.",
    ),
  );

  return aggregateChecks("Usage Analytics", checks);
}
