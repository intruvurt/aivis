import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runTenantBoundaryCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "tenant-boundary-route-isolation",
      [
        "server/src/tests/tenantIsolationRoutes.test.ts",
        "server/src/tests/evidenceRoutes.test.ts",
        "server/src/tests/analyzeCompilerRoutes.test.ts",
        "server/src/tests/citeLedgerMultimodalIsolation.test.ts",
        "server/src/tests/billingEntitlementGateIsolation.test.ts",
        "server/src/tests/mentionsWorkspaceIsolation.test.ts",
        "server/src/tests/trackingWorkspaceIsolation.test.ts",
        "server/src/tests/cloudflareWorkspaceIsolation.test.ts",
        "server/src/tests/pipelineWorkspaceIsolation.test.ts",
        "server/src/tests/workspaceRequiredStrictResolution.test.ts",
      ],
      root,
      "Fix route-level tenant/workspace ownership checks and header-scope bypass paths.",
    ),
  );

  checks.push(
    testCheck(
      "tenant-boundary-db-adversarial",
      ["server/src/tests/tenantIsolationAdversarial.db.test.ts"],
      root,
      "Fix DB-level tenant predicates and cross-tenant leakage paths.",
    ),
  );

  return aggregateChecks("Tenant Boundary", checks);
}
