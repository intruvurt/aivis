import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runExtractionAbuseControlsCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "evidence-estimate-and-caps",
      ["server/src/tests/evidenceRoutes.test.ts"],
      root,
      "Fix extraction abuse controls so page, duration, upload, and rate/cap policy is enforced before expensive evidence processing begins.",
    ),
  );

  return aggregateChecks("Extraction Abuse Controls", checks);
}
