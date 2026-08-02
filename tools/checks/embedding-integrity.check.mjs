import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runEmbeddingIntegrityCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "graph-embedding-schema-integrity",
      ["server/src/tests/graphEntitiesSchema.integration.test.ts"],
      root,
      "Fix graph embedding schema and FK wiring so vector writes are tenant-safe, dimension-correct, and ingestion paths do not silently degrade.",
    ),
  );

  return aggregateChecks("Embedding Integrity", checks);
}
