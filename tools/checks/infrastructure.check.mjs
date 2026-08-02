import fs from "node:fs";
import path from "node:path";
import {
  aggregateChecks,
  makeEvidence,
  normalizeStatus,
  requiredEnvReport,
  runCommand,
} from "./utils.mjs";

export async function runInfrastructureCheck({ root }) {
  const checks = [];

  const ciContract = runCommand(
    process.execPath,
    [path.join(root, "tools", "check-ci-contract.mjs")],
    { cwd: root },
  );
  checks.push({
    id: "ci-contract",
    status: normalizeStatus(ciContract),
    reason:
      ciContract.status === 0 ? "CI contract verified" : "CI contract failed",
    remediation:
      "Fix CI contract mismatches in tools/check-ci-contract.mjs and workflow definitions.",
    evidence: makeEvidence(ciContract),
  });

  const envExamplePath = path.join(root, "server", ".env.example");
  if (!fs.existsSync(envExamplePath)) {
    checks.push({
      id: "env-example",
      status: "FAIL",
      reason: "server/.env.example not found",
      remediation:
        "Add server/.env.example with required production variables.",
      evidence: {},
    });
  } else {
    const envContent = fs.readFileSync(envExamplePath, "utf8");
    const keys = Array.from(
      new Set(
        (envContent.match(/^\s*([A-Z0-9_]+)\s*=/gm) || []).map((line) =>
          line.replace(/\s*=.*/, "").trim(),
        ),
      ),
    );
    const critical = keys.filter((k) =>
      /(DATABASE_URL|JWT_SECRET|STRIPE|OPENROUTER|SERP_API_KEY|FRONTEND_URL)/.test(
        k,
      ),
    );
    const report = requiredEnvReport(critical);
    checks.push({
      id: "env-contract",
      status: report.missing.length === 0 ? "PASS" : "FAIL",
      reason:
        report.missing.length === 0
          ? "Critical environment keys present"
          : "Critical environment keys missing",
      remediation:
        "Populate missing critical environment variables before release.",
      evidence: report,
    });
  }

  return aggregateChecks("Infrastructure", checks);
}
