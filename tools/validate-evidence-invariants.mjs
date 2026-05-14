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
