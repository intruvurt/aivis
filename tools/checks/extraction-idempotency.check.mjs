import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runExtractionIdempotencyCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "evidence-credit-idempotency",
      ["server/src/tests/evidenceCreditLedgerLifecycle.test.ts"],
      root,
      "Fix extraction retry idempotency so duplicate execution cannot double-charge credits.",
    ),
  );

  return aggregateChecks("Extraction Idempotency", checks);
}
