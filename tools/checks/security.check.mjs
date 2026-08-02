import path from "node:path";
import {
  aggregateChecks,
  makeEvidence,
  normalizeStatus,
  runCommand,
  testCheck,
} from "./utils.mjs";

export async function runSecurityCheck({ root }) {
  const checks = [];

  const secretScan = runCommand(
    process.execPath,
    [
      path.join(root, "tools", "secret-scan.mjs"),
      "--json",
      "--strict-allowlist",
    ],
    { cwd: root },
  );
  checks.push({
    id: "secret-scan",
    status: normalizeStatus(secretScan),
    reason:
      secretScan.status === 0 ? "Secret scan passed" : "Secret scan failed",
    remediation:
      "Remove secrets and fix allowlist policy violations reported by tools/secret-scan.mjs.",
    evidence: makeEvidence(secretScan),
  });

  checks.push(
    testCheck(
      "auth-token-matrix",
      [
        "server/src/tests/e2e_auth.test.ts",
        "server/src/tests/apiProtection.test.ts",
      ],
      root,
      "Fix expired/invalid token handling and auth failure responses.",
    ),
  );

  checks.push(
    testCheck(
      "authorization-matrix",
      [
        "server/src/tests/featureRoutesAccess.test.ts",
        "server/src/tests/routeProtectionMatrix.test.ts",
      ],
      root,
      "Fix role-action authorization matrix regressions and privilege escalation protections.",
    ),
  );

  return aggregateChecks("Security", checks);
}
