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
    console.error(
      `[secret-scan] ERROR: failed to parse ${POLICY_PATH}: ${e instanceof Error ? e.message : String(e)}`,
    );
    // Fail closed — policy parse errors must not allow CI to continue silently
    process.exit(1);
  }
}

// If CI requires strict scanning of allowlisted paths, enforce it (fail-fast)
// Determine strict mode: CLI flag, explicit environment variable, or CI policy
const envStrict =
  (process.env.SECRET_SCAN_STRICT || "").toLowerCase() === "1" ||
  (process.env.SECRET_SCAN_STRICT || "").toLowerCase() === "true";
const strictEffective = strictAllowlist || envStrict;
if (
  process.env.CI &&
  policy &&
  policy.requireStrictCiScan &&
  !strictEffective
) {
  console.error(
    "[secret-scan] CI policy requires running with --strict-allowlist or SECRET_SCAN_STRICT=true. Failing build.",
  );
  process.exit(1);
}

const jsonOutput = args.has("--json");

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
  // Additional common provider patterns (Stripe, OpenAI, Google, Slack, Anthropic)
  { name: "stripe-secret-key", re: /\bsk_(test|live)_[A-Za-z0-9]{24,}\b/g },
  { name: "openai-secret-key", re: /\bsk-[A-Za-z0-9]{24,}\b/g },
  { name: "anthropic-api-key", re: /\bsk-ant-[A-Za-z0-9-_]{20,}\b/g },
  { name: "google-api-key", re: /\bAIza[0-9A-Za-z-_]{35}\b/g },
  { name: "slack-token", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
];

// Rule metadata for classification and remediation guidance
const RULE_META = {
  "private-key-block": {
    severity: "critical",
    confidence: "high",
    remediation: "Rotate private keys and remove from repo",
  },
  "postgres-credential-url": {
    severity: "high",
    confidence: "high",
    remediation: "Rotate DB credentials and remove URL from repo",
  },
  "neon-password-token": {
    severity: "high",
    confidence: "medium",
    remediation: "Rotate token and verify usage",
  },
  "aws-access-key": {
    severity: "high",
    confidence: "high",
    remediation: "Rotate AWS keys and remove from repo",
  },
  "github-token": {
    severity: "high",
    confidence: "high",
    remediation: "Revoke token and rotate if it's in use",
  },
  "github-finegrained-token": {
    severity: "high",
    confidence: "high",
    remediation: "Revoke token and rotate if it's in use",
  },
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
  if (res.status === 0 && res.stdout) {
    return res.stdout
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean)
      .filter((p) => existsSync(p));
  }

  // Git failed or is unavailable (shallow clone/CI). Fall back to filesystem walk.
  console.warn(
    "[secret-scan] Warning: git ls-files failed or returned no output — falling back to filesystem walk",
  );
  return walkWorkspaceFiles();
}

function walkWorkspaceFiles() {
  const root = process.cwd();
  const results = [];
  const ignoredDirs = new Set([
    "node_modules",
    "dist",
    ".git",
    "coverage",
    ".cache",
  ]);

  function walk(dir) {
    let list = [];
    try {
      list = readFileSync
        ? require("fs").readdirSync(dir, { withFileTypes: true })
        : [];
    } catch (e) {
      return;
    }
    for (const entry of list) {
      const name = entry.name || entry;
      const full = require("path").join(dir, name);
      if (entry.isDirectory && ignoredDirs.has(name)) continue;
      try {
        const stat = require("fs").statSync(full);
        if (stat.isDirectory()) {
          if (ignoredDirs.has(name)) continue;
          walk(full);
        } else if (stat.isFile()) {
          results.push(full);
        }
      } catch {
        // ignore
      }
    }
  }

  walk(root);
  return results;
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
if (existingAllowlisted.length > 0 && !strictEffective) {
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
if (strictEffective) {
  for (const p of existingAllowlisted) {
    if (!files.includes(p) && existsSync(p)) files.push(p);
  }
}

const violations = [];

for (const file of files) {
  // When not in strict mode, skip allowlisted paths; otherwise include them.
  if (!strictEffective && PATH_ALLOWLIST.has(file)) continue;
  const findings = scanFile(file).map((f) => {
    const meta = RULE_META[f.rule] || {};
    return {
      ...f,
      severity: meta.severity || "medium",
      confidence: meta.confidence || "medium",
      remediation: meta.remediation || null,
    };
  });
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
  if (jsonOutput) {
    const out = {
      status: "failed",
      filesScanned: files.length,
      findings: violations,
    };
    console.log(JSON.stringify(out, null, 2));
  }
  process.exit(1);
}
const okMsg = `[secret-scan] OK (${files.length} files scanned, mode=${stagedOnly ? "staged" : "all"})`;
if (jsonOutput) {
  console.log(
    JSON.stringify({ status: "ok", filesScanned: files.length }, null, 2),
  );
} else {
  console.log(okMsg);
}
