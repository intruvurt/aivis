import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runEvidenceBillingCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "evidence-credit-overflow-order",
      ["server/src/tests/evidenceCreditPurchasedOverflow.test.ts"],
      root,
      "Fix included-versus-purchased Evidence Credit consumption order so included monthly credits are consumed before purchased top-ups.",
    ),
  );

  checks.push(
    testCheck(
      "evidence-credit-metering",
      ["server/src/tests/multimodalEvidenceCredits.test.ts"],
      root,
      "Fix weighted Evidence Credit costs for image, PDF, and video extraction.",
    ),
  );

  return aggregateChecks("Evidence Billing", checks);
}
