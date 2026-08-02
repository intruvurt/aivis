import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runAnalyzeRuntimeChainCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "analyze-runtime-chain",
      ["server/src/tests/analyzeRuntimeChain.test.ts"],
      root,
      "Restore a single canonical /api/analyze route and ensure workspace authorization happens before usage charging middleware.",
    ),
  );

  return aggregateChecks("Analyze Runtime Chain", checks);
}
