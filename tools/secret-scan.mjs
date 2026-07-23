import { readFileSync, existsSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";

const args = new Set(process.argv.slice(2));
const stagedOnly = args.has("--staged");
const strictAllowlist = args.has("--strict-allowlist");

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

// Load optional policy file to make allowlist and CI requirements explicit
const POLICY_PATH = "tools/secret-scan-policy.json";
let policy = null;
if (existsSync(POLICY_PATH)) {
  try {
    policy = JSON.parse(readFileSync(POLICY_PATH, "utf8"));
    if (Array.isArray(policy.allowlistedPaths)) {
      for (const p of policy.allowlistedPaths) PATH_ALLOWLIST.add(p);
    }
  } catch (e) {
    console.warn(
      `[secret-scan] Warning: failed to parse ${POLICY_PATH}: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
}

// If CI requires strict scanning of allowlisted paths, enforce it (fail-fast)
if (
  process.env.CI &&
  policy &&
  policy.requireStrictCiScan &&
  !strictAllowlist
) {
  console.error(
    "[secret-scan] CI policy requires running with --strict-allowlist. Failing build.",
  );
  process.exit(1);
}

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

// Severity mapping for rules (used to classify findings)
const SEVERITY = {
  "private-key-block": "critical",
  "postgres-credential-url": "high",
  "neon-password-token": "high",
  "aws-access-key": "high",
  "github-token": "high",
  "github-finegrained-token": "high",
};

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

let files = gitFileList().filter(shouldScan);
// Warn about any allowlisted files that exist on disk so operators know
// the scanner intentionally skipped them (audit blind spot) unless running
// in strict mode where we'll include them in scanning.
const existingAllowlisted = Array.from(PATH_ALLOWLIST).filter((p) =>
  existsSync(p),
);
if (existingAllowlisted.length > 0 && !strictAllowlist) {
  console.warn(
    `[secret-scan] WARNING: ${existingAllowlisted.length} allowlisted file(s) present and skipped:`,
  );
  for (const p of existingAllowlisted) console.warn(`  - ${p}`);
  console.warn(
    `[secret-scan] NOTE: these paths are a permanent blind spot for the scanner — do not paste real credentials into them.`,
  );
}

// If strict allowlist scanning is requested, explicitly add allowlisted paths
// into the scan set so CI can verify they contain no real secrets.
if (strictAllowlist) {
  for (const p of existingAllowlisted) {
    if (!files.includes(p) && existsSync(p)) files.push(p);
  }
}

const violations = [];

for (const file of files) {
  // When not in strict mode, skip allowlisted paths; otherwise include them.
  if (!strictAllowlist && PATH_ALLOWLIST.has(file)) continue;
  const findings = scanFile(file).map((f) => ({
    ...f,
    severity: SEVERITY[f.rule] || "medium",
  }));
  if (findings.length) violations.push({ file, findings });
}

if (violations.length > 0) {
  console.error(
    `[secret-scan] Found ${violations.length} file(s) with potential secrets:`,
  );
  for (const v of violations) {
    console.error(`- ${v.file}`);
    for (const f of v.findings.slice(0, 8)) {
      console.error(`  • ${f.rule} [${f.severity || "medium"}]: ${f.value}`);
    }
  }
  process.exit(1);
}

console.log(
  `[secret-scan] OK (${files.length} files scanned, mode=${stagedOnly ? "staged" : "all"})`,
);
