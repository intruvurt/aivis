import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { aggregateChecks, testCheck } from "./utils.mjs";

function auditAccessInvariantCheck(root) {
  const candidates = [];
  // Authorization checks belong at the user-facing boundary: routes and
  // controllers. Internal services/workers/models operate on already-authorized
  // job context (they read audits they just created), so scanning them would
  // produce false positives with no security value.
  const scanDirs = [
    path.join(root, "server", "src", "routes"),
    path.join(root, "server", "src", "controllers"),
  ];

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

  for (const dir of scanDirs) {
    if (existsSync(dir)) walk(dir);
  }

  const violations = [];
  const helpers = [
    "auditAccess",
    "loadAccessibleAudit",
    "userCanAccessAudit",
    "loadAccessibleAuditWithColumns",
  ];

  // A raw audit read is only a cross-tenant risk when a user-facing route or
  // controller selects an audit by id WITHOUT scoping to user_id/workspace_id.
  // Scoped reads (WHERE user_id = $N or workspace_id = $N) are safe. Public
  // share/badge/session endpoints are intentionally public and excluded.
  const unscopedReadRe =
    /FROM\s+audits\b[\s\S]{0,500}?\bWHERE\b[\s\S]{0,500}?\bid\s*=\s*\$[\s\S]{0,500}?(?:;|`)/gi;

  // Public-by-design endpoints that read audits by an opaque bearer token
  // (anonymous scan session, public share slug, score badge). The token IS the
  // authorization, so these are intentionally not routed through the helper.
  const publicByDesign = [
    "publicScanRoutes.ts", // anonymous /api/public/scan/:sessionId + /share/:token
    "badgeRoutes.ts", // public score badge SVG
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
    if (usesHelper) {
      continue;
    }
    if (publicByDesign.some((name) => file.endsWith(name))) {
      continue;
    }
    // Only flag statements that read by audit id without user/workspace scoping.
    const matches = [...text.matchAll(unscopedReadRe)];
    const unscoped = matches.filter((m) => {
      const stmt = m[0];
      const scoped =
        /\buser_id\s*=\s*\$/.test(stmt) || /\bworkspace_id\s*=\s*\$/.test(stmt);
      return !scoped;
    });
    if (unscoped.length > 0) {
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
