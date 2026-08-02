import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runTenancyCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "tenant-route-isolation",
      [
        "server/src/tests/tenantIsolationRoutes.test.ts",
        "server/src/tests/evidenceRoutes.test.ts",
        "server/src/tests/analyzeCompilerRoutes.test.ts",
        "server/src/tests/billingEntitlementGateIsolation.test.ts",
        "server/src/tests/citeLedgerMultimodalIsolation.test.ts",
        "server/src/tests/mentionsWorkspaceIsolation.test.ts",
      ],
      root,
      "Fix route-level tenant guards to prevent cross-tenant read/export access.",
    ),
  );

  checks.push(
    testCheck(
      "tenant-db-adversarial",
      ["server/src/tests/tenantIsolationAdversarial.db.test.ts"],
      root,
      "Fix DB-level tenant predicates and side-channel leakage paths.",
    ),
  );

  return aggregateChecks("Tenant Isolation", checks);
}
