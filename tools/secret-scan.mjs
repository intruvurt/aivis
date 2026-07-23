import { readFileSync, existsSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";

const args = new Set(process.argv.slice(2));
const stagedOnly = args.has("--staged");

const INCLUDE_EXT = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
  ".yaml",
  ".yml",
  ".env",
  ".sql",
  ".md",
  ".txt",
  ".sh",
  ".ps1",
]);

const BINARY_MAX_BYTES = 2 * 1024 * 1024;

// Files in this allowlist are intentionally skipped by the scanner because
// they contain example/private-key templates or benign-looking secrets that
// would otherwise produce false positives. NOTE: this is a permanent blind
// spot for the scanner — if a real credential is ever pasted into any of
// these files the scanner will not catch it. Review these paths periodically.
const PATH_ALLOWLIST = new Set([
  "scripts/restore-to-supabase.mjs",
  "server/src/lib/safeLogging.ts",
]);

const rules = [
  { name: "neon-password-token", re: /\bnpg_[A-Za-z0-9]{8,}\b/g },
  { name: "aws-access-key", re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: "github-token", re: /\bghp_[A-Za-z0-9]{36}\b/g },
  { name: "github-finegrained-token", re: /\bgithub_pat_[A-Za-z0-9_]{50,}\b/g },
  {
    name: "private-key-block",
    re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP |DSA )?PRIVATE KEY-----/g,
  },
  {
    name: "postgres-credential-url",
    re: /postgres(?:ql)?:\/\/[^\s:@]+:[^\s@]+@[^\s]+/gi,
  },
];

function isPlaceholderUrl(text) {
  return /postgres(?:ql)?:\/\/(?:user|username|postgres)\:(?:pass|password|example|your_password|\.{3})@/i.test(
    text,
  );
}

function gitFileList() {
  const cmd = stagedOnly
    ? ["diff", "--cached", "--name-only", "--diff-filter=ACMR"]
    : ["ls-files"];
  const res = spawnSync("git", cmd, { encoding: "utf8" });
  if (res.status !== 0) {
    console.error("[secret-scan] Unable to read git file list");
    process.exit(res.status || 1);
  }
  return res.stdout
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
    .filter((p) => existsSync(p));
}

function extensionOf(path) {
  const idx = path.lastIndexOf(".");
  return idx >= 0 ? path.slice(idx).toLowerCase() : "";
}

function shouldScan(path) {
  if (path.startsWith(".git/")) return false;
  if (path.includes("/node_modules/")) return false;
  if (path.includes("/dist/")) return false;
  if (path.includes("/coverage/")) return false;
  const ext = extensionOf(path);
  return (
    INCLUDE_EXT.has(ext) ||
    path.endsWith(".env") ||
    path.endsWith(".env.example")
  );
}

function scanFile(path) {
  const size = statSync(path).size;
  if (size > BINARY_MAX_BYTES) return [];

  let text = "";
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return [];
  }

  const findings = [];
  for (const rule of rules) {
    const matches = text.match(rule.re) || [];
    for (const match of matches) {
      if (rule.name === "postgres-credential-url" && isPlaceholderUrl(match))
        continue;
      findings.push({ rule: rule.name, value: match.slice(0, 120) });
    }
  }
  return findings;
}

const files = gitFileList().filter(shouldScan);
// Warn about any allowlisted files that exist on disk so operators know
// the scanner intentionally skipped them (audit blind spot).
const existingAllowlisted = Array.from(PATH_ALLOWLIST).filter((p) =>
  existsSync(p),
);
if (existingAllowlisted.length > 0) {
  console.warn(
    `[secret-scan] WARNING: ${existingAllowlisted.length} allowlisted file(s) present and skipped:`,
  );
  for (const p of existingAllowlisted) console.warn(`  - ${p}`);
  console.warn(
    `[secret-scan] NOTE: these paths are a permanent blind spot for the scanner — do not paste real credentials into them.`,
  );
}
const violations = [];

for (const file of files) {
  if (PATH_ALLOWLIST.has(file)) continue;
  const findings = scanFile(file);
  if (findings.length) violations.push({ file, findings });
}

if (violations.length > 0) {
  console.error(
    `[secret-scan] Found ${violations.length} file(s) with potential secrets:`,
  );
  for (const v of violations) {
    console.error(`- ${v.file}`);
    for (const f of v.findings.slice(0, 4)) {
      console.error(`  • ${f.rule}: ${f.value}`);
    }
  }
  process.exit(1);
}

console.log(
  `[secret-scan] OK (${files.length} files scanned, mode=${stagedOnly ? "staged" : "all"})`,
);
