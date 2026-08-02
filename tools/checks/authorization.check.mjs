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
      "api-protection",
      ["server/src/tests/apiProtection.test.ts"],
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
