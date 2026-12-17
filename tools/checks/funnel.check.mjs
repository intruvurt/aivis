import {
  aggregateChecks,
  makeEvidence,
  normalizeStatus,
  npmCommand,
  runCommand,
  testCheck,
} from "./utils.mjs";

// The client export/stripe smoke files are live-API scripts run by
// client/__tests__/smoke.run.ts, not vitest tests, so vitest can never find
// them. They need a reachable API and a test account.
const SMOKE_ENV_KEYS = [
  "AIVIS_API_URL",
  "AIVIS_TEST_EMAIL",
  "AIVIS_TEST_PASSWORD",
  "AIVIS_TEST_API_KEY",
];

function exportSmokeCheck(root) {
  const missing = SMOKE_ENV_KEYS.filter((k) => !process.env[k]);
  const remediation =
    "Fix paid funnel/export capability regressions for starter/alignment/signal flows.";
  if (missing.length > 0) {
    return {
      id: "export-smoke",
      status: "FAIL",
      reason: `export-smoke needs a test account and API: set ${missing.join(", ")} (see client/__tests__/env.smoke.example)`,
      remediation,
      evidence: { missingEnv: missing },
    };
  }
  const result = runCommand(
    npmCommand(),
    [
      "--prefix",
      "client",
      "exec",
      "--",
      "tsx",
      "__tests__/smoke.run.ts",
      "--suite=exports,stripe",
    ],
    { cwd: root },
  );
  return {
    id: "export-smoke",
    status: normalizeStatus(result),
    reason: result.status === 0 ? "export-smoke passed" : "export-smoke failed",
    remediation,
    evidence: makeEvidence(result),
  };
}

export async function runFunnelCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "quick-snapshot-smoke",
      ["server/src/tests/quickSnapshot.test.ts"],
      root,
      "Fix quick snapshot funnel regression in scan, result rendering, or recommendations path.",
    ),
  );

  checks.push(
    testCheck(
      "e2e-audit-flow",
      ["server/src/tests/e2e-audit-flow.test.ts"],
      root,
      "Fix signup/scan/persist/report flow regressions in end-to-end audit pipeline.",
    ),
  );

  checks.push(exportSmokeCheck(root));

  return aggregateChecks("User Funnel", checks);
}
