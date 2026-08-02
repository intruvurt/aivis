import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runTierContractParityCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "shared-tier-contract-parity",
      [
        "server/src/tests/sharedTierContractParity.test.ts",
        "server/src/tests/stripePlanParity.test.ts",
      ],
      root,
      "Fix shared/types canonical and client-safe contract drift so pricing and tier limits remain identical.",
    ),
  );

  return aggregateChecks("Tier Contract Parity", checks);
}
