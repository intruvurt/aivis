import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { aggregateChecks, testCheck } from "./utils.mjs";

function auditAccessInvariantCheck(root) {
  const candidates = [];
  const scanDir = path.join(root, "server", "src");

  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (
          entry.name === "node_modules" ||
          entry.name === "dist" ||
          entry.name === ".git"
        ) {
          continue;
        }
        walk(fullPath);
      } else if (entry.isFile() && /\.(ts|tsx|js|mjs|cjs)$/.test(entry.name)) {
        candidates.push(fullPath);
      }
    }
  }

  walk(scanDir);

  const violations = [];
  const helpers = [
    "auditAccess",
    "loadAccessibleAudit",
    "userCanAccessAudit",
    "loadAccessibleAuditWithColumns",
  ];

  for (const file of candidates) {
    const text = readFileSync(file, "utf8");
    if (!/\b(audit|audit_id|auditId|auditRunId)\b/.test(text)) {
      continue;
    }
    if (!/FROM\s+audits\b/i.test(text)) {
      continue;
    }
    const usesHelper = helpers.some((helper) => text.includes(helper));
    if (!usesHelper) {
      violations.push(path.relative(root, file));
    }
  }

  return {
    id: "audit-access-invariant",
    status: violations.length === 0 ? "PASS" : "FAIL",
    reason:
      violations.length === 0
        ? "No raw audit-table authorization queries found outside the canonical helper layer."
        : `Raw audit access queries found without an approved helper: ${violations.join(", ")}`,
    remediation:
      "Use loadAccessibleAudit/loadAccessibleAuditWithColumns/userCanAccessAudit for audit access checks and keep workspace membership checks in the canonical helper.",
    evidence: { violations },
  };
}

export async function runAuthorizationCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "route-protection-matrix",
      ["server/src/tests/routeProtectionMatrix.test.ts"],
      root,
      "Fix route role/tier protections and expected status contracts.",
    ),
  );

  checks.push(
    testCheck(
      "route-graph-integrity",
      ["server/src/tests/serverRouteGraphIntegrity.test.ts"],
      root,
      "Fix duplicate/incorrect route registration in server entrypoint.",
    ),
  );

  checks.push(
    testCheck(
      "api-protection",
      [
        "server/src/tests/apiProtection.test.ts",
        "server/src/tests/mcpToolsAccessToken.test.ts",
        "server/src/tests/freeToolsJobAccessToken.test.ts",
        "server/src/tests/internalCompilerRoutesAuth.test.ts",
        "server/src/tests/v1QueueOwnershipIsolation.test.ts",
        "server/src/tests/featureStatusRoute.test.ts",
        "server/src/tests/fixWorkerOwnershipIsolation.test.ts",
        "server/src/tests/prWorkerOwnershipIsolation.test.ts",
        "server/src/tests/exportQueueWorkerOwnershipIsolation.test.ts",
        "server/src/tests/datasetVisibilityOwnershipIsolation.test.ts",
        "server/src/tests/citationVerificationWorkerOwnershipIsolation.test.ts",
        "server/src/tests/scoreSnapshotOwnershipIsolation.test.ts",
      ],
      root,
      "Fix auth middleware behavior for missing/invalid/expired credentials.",
    ),
  );

  checks.push(auditAccessInvariantCheck(root));

  checks.push(
    testCheck(
      "e2e-auth-invalid-token",
      ["server/src/tests/e2e_auth.test.ts"],
      root,
      "Fix token validation and authorization handling in auth flows.",
    ),
  );

  return aggregateChecks("Authorization", checks);
}
