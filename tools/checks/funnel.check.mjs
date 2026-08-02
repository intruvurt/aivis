import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runFunnelCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "quick-snapshot-smoke",
      ["server/src/tests/quickSnapshot.spec.ts"],
      root,
      "Fix quick snapshot funnel regression in scan, result rendering, or recommendations path.",
    ),
  );

  checks.push(
    testCheck(
      "e2e-audit-flow",
      ["server/src/tests/e2e-audit-flow.test.ts"],
      root,
      "Fix signup/scan/persist/report flow regressions in end-to-end audit pipeline.",
    ),
  );

  checks.push(
    testCheck(
      "export-smoke",
      ["__tests__/export.smoke.ts", "__tests__/stripe.smoke.ts"],
      root,
      "Fix paid funnel/export capability regressions for starter/alignment/signal flows.",
      "client",
    ),
  );

  return aggregateChecks("User Funnel", checks);
}
