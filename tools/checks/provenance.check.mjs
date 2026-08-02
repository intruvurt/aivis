import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runProvenanceCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "audit-response-ancestry",
      ["server/src/tests/auditResponseAncestry.test.ts"],
      root,
      "Fix generated_from provenance payload and deterministic hash generation.",
    ),
  );

  checks.push(
    testCheck(
      "score-ancestry-verification",
      ["server/src/tests/scoreAncestry.verify.test.ts"],
      root,
      "Fix verifyScoreAncestry tamper detection for evidence, metadata, and score inputs.",
    ),
  );

  checks.push(
    testCheck(
      "audit-grounding",
      ["server/src/tests/auditGrounding.test.ts"],
      root,
      "Fix grounding contract to ensure score claims remain evidence-backed.",
    ),
  );

  return aggregateChecks("Score Provenance", checks);
}
