#!/usr/bin/env node
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = process.cwd();
const GLOB_ROOT = "client/src";
const rawArgs = process.argv.slice(2);
const args = new Set(rawArgs);
const jsonOutput = args.has("--json");
const writeReport = args.has("--report");
// --fail-on <level> where level is one of: none|safe|suspicious|high-risk
let failOnLevel = null;
const foIndex = rawArgs.indexOf("--fail-on");
if (foIndex >= 0 && rawArgs[foIndex + 1])
  failOnLevel = String(rawArgs[foIndex + 1]);
const envStrict = process.env.THEME_SCAN_STRICT === "1";

const FAIL_LEVELS = { safe: 0, suspicious: 1, "high-risk": 2 };

function shouldFailBasedOn(findings, level) {
  if (!level) return false;
  const target = FAIL_LEVELS[level] ?? null;
  if (target === null) return false;
  for (const f of findings) {
    const sev = FAIL_LEVELS[f.category] ?? (f.severity === "high" ? 2 : 1);
    if (sev >= target) return true;
  }
  return false;
}

function walkFiles(dir, exts = [".ts", ".tsx", ".js", ".jsx"]) {
  const out = [];
  const entries = readdirSync(dir, { withFileTypes: true });
  if (!entries) return out;
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walkFiles(p, exts));
    else if (exts.some((x) => p.endsWith(x))) out.push(p);
  }
  return out;
}

function findClassLiterals(text) {
  const results = [];
  const regex = /className\s*=\s*(?:"([^"]+)"|'([^']+)'|`([^`]+)`)/g;
  let m;
  while ((m = regex.exec(text)) !== null) {
    const val = m[1] ?? m[2] ?? m[3];
    const start = m.index;
    const before = text.slice(0, start);
    const line = before.split("\n").length;
    results.push({ class: val.trim(), line });
  }
  return results;
}

function analyzeClass(classStr) {
  const hasTextBlack = /\btext-black(?:\/\d{1,3})?\b/.test(classStr);
  const hasDarkVariant = /\bdark:[^\s]+\b/.test(classStr);
  const hasDarkBg = /\bdark:bg-[^\s]+\b/.test(classStr);
  const hasDarkTextBlack = /\bdark:text-black(?:\/\d{1,3})?\b/.test(classStr);
  const hasDarkTextOverride = /\bdark:text-[^\s]+\b/.test(classStr);
  const hasPlaceholders =
    /\b(placeholder-black|border-black|ring-black)\b/.test(classStr);
  const hasBgWhite = /\bbg-white\b/.test(classStr);

  if (!hasTextBlack && !hasDarkTextBlack && !hasPlaceholders) return null;

  let category = "suspicious";
  let severity = "medium";
  let fix = "Review context; consider using semantic tokens (text-foreground)";

  // High-risk when black text exists alongside dark background/variants
  // and there is NO dark-mode text override present.
  if (hasTextBlack && (hasDarkBg || hasDarkVariant) && !hasDarkTextOverride) {
    category = "high-risk";
    severity = "high";
    fix =
      "Replace with semantic token (text-foreground) or add dark:text-white override";
  }

  // Explicit dark:text-black is high-risk
  if (hasDarkTextBlack) {
    category = "high-risk";
    severity = "high";
    fix = "Remove dark:text-black; use semantic tokens or dark:text-white";
  }

  if (hasTextBlack && hasBgWhite) {
    category = "safe";
    severity = "low";
    fix = "OK: text-black on light bg is intentional";
  }

  return { category, severity, fix, hasDarkTextOverride };
}

const files = existsSync(GLOB_ROOT) ? walkFiles(join(ROOT, GLOB_ROOT)) : [];
const findings = [];

for (const file of files) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  const literals = findClassLiterals(text);
  for (const lit of literals) {
    const analysis = analyzeClass(lit.class);
    if (analysis) {
      findings.push({
        file: file.replace(ROOT + "\\", ""),
        line: lit.line,
        class: lit.class,
        ...analysis,
      });
    }
  }
}

function getCommitSha() {
  try {
    const res = spawnSync("git", ["rev-parse", "--short", "HEAD"], {
      encoding: "utf8",
    });
    if (res.status === 0) return String(res.stdout || "").trim();
    return null;
  } catch {
    return null;
  }
}

const summary = {
  tool: "detect-dark-black",
  version: 1,
  generatedAt: new Date().toISOString(),
  commit: getCommitSha(),
  args: rawArgs,
  coverage: { filesScanned: files.length, literalClassesOnly: true },
  filesScanned: files.length,
  findingsCount: findings.length,
  findings,
};

if (writeReport) {
  try {
    const jsonPath = "docs/theme-contrast.json";
    const mdPath = "docs/theme-contrast.md";
    writeFileSync(jsonPath, JSON.stringify(summary, null, 2));
    const groups = { safe: [], suspicious: [], "high-risk": [] };
    for (const f of findings) groups[f.category]?.push(f);
    let md = `# Theme Contrast Report\n\nGenerated: ${summary.generatedAt}\n\n`;
    md += `Files scanned: ${summary.filesScanned}  \nFindings: ${summary.findingsCount}\n\n`;
    md += "## High-risk\n\n";
    for (const r of groups["high-risk"])
      md += `- ${r.file}#L${r.line}: \`${r.class}\` → ${r.fix}\n`;
    md += "\n## Suspicious\n\n";
    for (const r of groups["suspicious"])
      md += `- ${r.file}#L${r.line}: \`${r.class}\` → ${r.fix}\n`;
    md += "\n## Safe\n\n";
    for (const r of groups["safe"])
      md += `- ${r.file}#L${r.line}: \`${r.class}\`\n`;
    writeFileSync(mdPath, md);
    if (jsonOutput) console.log(JSON.stringify(summary, null, 2));
    else
      console.log(`[detect-dark-black] Report written: ${jsonPath}, ${mdPath}`);
  } catch (e) {
    console.error(
      "[detect-dark-black] ERROR writing report:",
      e instanceof Error ? e.message : e,
    );
    process.exit(2);
  }
} else {
  if (jsonOutput) console.log(JSON.stringify(summary, null, 2));
  else
    console.log(
      `[detect-dark-black] findings=${findings.length} filesScanned=${files.length}`,
    );
}

const effectiveFailLevel = envStrict ? "high-risk" : failOnLevel;
if (effectiveFailLevel && shouldFailBasedOn(findings, effectiveFailLevel)) {
  console.error(
    `[detect-dark-black] FAIL: findings detected at or above level ${effectiveFailLevel}`,
  );
  process.exit(1);
}

process.exit(0);
