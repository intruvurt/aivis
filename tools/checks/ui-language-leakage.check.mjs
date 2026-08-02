import fs from "node:fs";
import path from "node:path";

import { aggregateChecks } from "./utils.mjs";

const FORBIDDEN_TOKENS = [
  "confidence_gate_failed",
  "pipeline_stage_4",
  "worker_commit_error",
  "model_router_state",
];

function listFilesRecursive(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist") continue;
      listFilesRecursive(fullPath, out);
      continue;
    }
    if (!/\.(ts|tsx|js|jsx|html|md)$/i.test(entry.name)) continue;
    out.push(fullPath);
  }
  return out;
}

export async function runUiLanguageLeakageCheck({ root }) {
  const clientRoot = path.join(root, "client", "src");
  const files = fs.existsSync(clientRoot) ? listFilesRecursive(clientRoot) : [];

  const violations = [];
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    for (const token of FORBIDDEN_TOKENS) {
      if (source.includes(token)) {
        violations.push({ file, token });
      }
    }
  }

  const check = {
    id: "ui-internal-terminology-leakage",
    status: violations.length === 0 ? "PASS" : "FAIL",
    reason:
      violations.length === 0
        ? "No forbidden internal-only tokens found in client-visible source files."
        : `Found ${violations.length} potential internal token leaks in client-facing source.`,
    remediation:
      "Replace internal system/debug token language with user-facing value language in client-visible copy and UI states.",
    evidence: {
      inspectedFiles: files.length,
      violations: violations.map((v) => ({
        file: path.relative(root, v.file).replaceAll("\\", "/"),
        token: v.token,
      })),
    },
  };

  return aggregateChecks("UI Language Hygiene", [check]);
}
