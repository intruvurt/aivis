import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runEvidenceMeteringCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "evidence-credit-metering",
      ["server/src/tests/multimodalEvidenceCredits.test.ts"],
      root,
      "Fix weighted evidence credit metering so image/PDF/video extraction costs are enforced.",
    ),
  );

  checks.push(
    testCheck(
      "evidence-credit-dashboard-contract",
      ["server/src/tests/billingLifecycleSimulation.test.ts"],
      root,
      "Fix entitlement summary payloads so audits and Evidence Credits remain aligned and visible.",
    ),
  );

  return aggregateChecks("Evidence Metering", checks);
}
