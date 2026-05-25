import fs from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();
const srcRoot = path.resolve(repoRoot, "server", "src");

function walk(dir, out = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "tests" || entry.name === "__tests__") continue;
      walk(fullPath, out);
      continue;
    }
    if (!/\.(ts|tsx|js|mjs)$/.test(entry.name)) continue;
    if (entry.name.endsWith(".test.ts") || entry.name.endsWith(".spec.ts"))
      continue;
    out.push(fullPath);
  }
  return out;
}

function toRel(abs) {
  return path.relative(repoRoot, abs).replace(/\\/g, "/");
}

const rules = [
  {
    id: "legacy-stream-events",
    pattern: /\b(CITE_FOUND|SCORE_UPDATED)\b/g,
    message:
      "Legacy stream event names are forbidden. Use cite:add / score:update / issue:add / fix:add.",
  },
  {
    id: "mock-scan-token",
    pattern: /\bscanMockData\b/g,
    message: "scanMockData token is forbidden in runtime code.",
  },
  {
    id: "synthetic-provenance",
    pattern:
      /\b(synthetic\s+(cite|citation|evidence|provenance)|fake\s+(cite|citation|evidence|provenance))\b/gi,
    message: "Synthetic/fake provenance wording detected in runtime code.",
  },
  {
    id: "runtime-ts-nocheck",
    pattern: /@ts-nocheck/g,
    message: "@ts-nocheck is forbidden in runtime source files.",
  },
];

const focusedNoTodoFiles = [
  "server/src/routes/auditRoutes.ts",
  "server/src/services/autoScoreFixService.ts",
  "server/src/agents/brandIntegrity/monitorAgent.ts",
];

const streamedParityAssertions = [
  {
    id: "stream-route-cite-ledger-pipeline",
    file: "server/src/server.ts",
    pattern:
      /runCiteLedgerPipeline\(\{[\s\S]*?auditRunId:\s*scanId[\s\S]*?scoreSource:\s*["']streamed_scan_orchestrator["']/m,
    message:
      "Stream route must invoke runCiteLedgerPipeline with auditRunId: scanId and streamed_scan_orchestrator scoreSource.",
  },
  {
    id: "stream-orchestrator-cite-ledger-write",
    file: "server/src/services/scanOrchestrator.ts",
    pattern:
      /persistCiteLedger\(\s*getPool\(\)\s*,\s*runtimeScanId\s*,\s*exaLedger\s*\)/m,
    message:
      "scanOrchestrator must persist Exa cite lineage to cite_ledger using runtimeScanId.",
  },
  {
    id: "cite-ledger-entity-anchor",
    file: "server/src/services/citeLedgerService.ts",
    pattern:
      /INSERT\s+INTO\s+cite_ledger_entity_links\s*\(cite_ledger_id,\s*audit_run_id,\s*entity_id\)\s*SELECT[\s\S]*?FROM\s+cite_ledger\s+cl[\s\S]*?WHERE\s+cl\.audit_run_id\s*=\s*\$2[\s\S]*?cl\.entity_id\s*=\s*\$1/m,
    message:
      "Cite-ledger pipeline must anchor streamed audit_run_id rows with non-null entity_id.",
  },
];

const violations = [];

if (!fs.existsSync(srcRoot)) {
  console.error(`[evidence-invariants] missing source root: ${srcRoot}`);
  process.exit(1);
}

for (const filePath of walk(srcRoot)) {
  const content = fs.readFileSync(filePath, "utf8");
  const rel = toRel(filePath);
  for (const rule of rules) {
    const matches = [...content.matchAll(rule.pattern)];
    for (const match of matches) {
      const idx = match.index ?? 0;
      const line = content.slice(0, idx).split(/\r?\n/).length;
      violations.push({
        rel,
        line,
        id: rule.id,
        message: rule.message,
        excerpt: String(match[0] || "").slice(0, 120),
      });
    }
  }
}

for (const relPath of focusedNoTodoFiles) {
  const absPath = path.resolve(repoRoot, relPath);
  if (!fs.existsSync(absPath)) continue;
  const content = fs.readFileSync(absPath, "utf8");
  const todoMatches = [...content.matchAll(/\bTODO\b/g)];
  for (const match of todoMatches) {
    const idx = match.index ?? 0;
    const line = content.slice(0, idx).split(/\r?\n/).length;
    violations.push({
      rel: relPath,
      line,
      id: "runtime-todo",
      message: "TODO markers are forbidden in this runtime-critical file.",
      excerpt: "TODO",
    });
  }
}

for (const assertion of streamedParityAssertions) {
  const absPath = path.resolve(repoRoot, assertion.file);
  if (!fs.existsSync(absPath)) {
    violations.push({
      rel: assertion.file,
      line: 1,
      id: assertion.id,
      message: `Required parity assertion file is missing: ${assertion.file}`,
      excerpt: assertion.file,
    });
    continue;
  }

  const content = fs.readFileSync(absPath, "utf8");
  if (!assertion.pattern.test(content)) {
    violations.push({
      rel: assertion.file,
      line: 1,
      id: assertion.id,
      message: assertion.message,
      excerpt: assertion.pattern.toString().slice(0, 120),
    });
  }
}

if (violations.length > 0) {
  console.error(`[evidence-invariants] violations: ${violations.length}`);
  for (const v of violations) {
    console.error(
      `- ${v.rel}:${v.line} [${v.id}] ${v.message} :: ${v.excerpt}`,
    );
  }
  process.exit(1);
}

console.log("[evidence-invariants] ok");
