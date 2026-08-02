import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runCitationReproducibilityCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "score-ancestry-reproducibility",
      [
        "server/src/tests/auditResponseAncestry.test.ts",
        "server/src/tests/scoreAncestry.verify.test.ts",
      ],
      root,
      "Fix citation/score provenance so identical evidence snapshots produce reproducible ancestry and tamper checks fail closed.",
    ),
  );

  return aggregateChecks("Citation Reproducibility", checks);
}
