import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runCitationIntegrityCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "citation-provenance-chain",
      [
        "server/src/tests/auditResponseAncestry.test.ts",
        "server/src/tests/scoreAncestry.verify.test.ts",
      ],
      root,
      "Fix citation/evidence provenance chain so outputs remain reproducible and tamper-evident.",
    ),
  );

  checks.push(
    testCheck(
      "citation-retrieval-integrity",
      [
        "server/src/tests/citationRobustness.ci.test.ts",
        "server/src/tests/modelCitationProfiles.test.ts",
      ],
      root,
      "Fix citation pipeline routing, retrieval grounding, and model-profile integrity drift.",
    ),
  );

  checks.push(
    testCheck(
      "embedding-integrity-suite",
      [
        "server/src/tests/graphEntitiesSchema.integration.test.ts",
        "server/src/tests/headingProjection.integration.test.ts",
      ],
      root,
      "Fix embedding/index schema drift that can break retrieval consistency and citation lineage.",
    ),
  );

  return aggregateChecks("Citation Integrity", checks);
}
