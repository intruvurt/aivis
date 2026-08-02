import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runAuthorizationCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "route-protection-matrix",
      ["server/src/tests/routeProtectionMatrix.test.ts"],
      root,
      "Fix route role/tier protections and expected status contracts.",
    ),
  );

  checks.push(
    testCheck(
      "route-graph-integrity",
      ["server/src/tests/serverRouteGraphIntegrity.test.ts"],
      root,
      "Fix duplicate/incorrect route registration in server entrypoint.",
    ),
  );

  checks.push(
    testCheck(
      "api-protection",
      [
        "server/src/tests/apiProtection.test.ts",
        "server/src/tests/mcpToolsAccessToken.test.ts",
        "server/src/tests/freeToolsJobAccessToken.test.ts",
        "server/src/tests/internalCompilerRoutesAuth.test.ts",
        "server/src/tests/v1QueueOwnershipIsolation.test.ts",
        "server/src/tests/featureStatusRoute.test.ts",
        "server/src/tests/fixWorkerOwnershipIsolation.test.ts",
        "server/src/tests/prWorkerOwnershipIsolation.test.ts",
        "server/src/tests/exportQueueWorkerOwnershipIsolation.test.ts",
        "server/src/tests/datasetVisibilityOwnershipIsolation.test.ts",
        "server/src/tests/citationVerificationWorkerOwnershipIsolation.test.ts",
        "server/src/tests/scoreSnapshotOwnershipIsolation.test.ts",
      ],
      root,
      "Fix auth middleware behavior for missing/invalid/expired credentials.",
    ),
  );

  checks.push(
    testCheck(
      "e2e-auth-invalid-token",
      ["server/src/tests/e2e_auth.test.ts"],
      root,
      "Fix token validation and authorization handling in auth flows.",
    ),
  );

  return aggregateChecks("Authorization", checks);
}
