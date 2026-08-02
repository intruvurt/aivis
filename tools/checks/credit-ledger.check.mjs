import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runCreditLedgerCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "evidence-credit-ledger-lifecycle",
      ["server/src/tests/evidenceCreditLedgerLifecycle.test.ts"],
      root,
      "Fix immutable evidence credit ledger reserve/commit/release/refund lifecycle and append-only writes.",
    ),
  );

  return aggregateChecks("Credit Ledger", checks);
}
