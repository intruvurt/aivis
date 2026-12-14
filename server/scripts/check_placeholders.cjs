#!/usr/bin/env node
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SRC_DIR = path.join(ROOT, "src");
const ENV_FILE = path.join(ROOT, ".env");

const PLACEHOLDER_PATTERNS = [
  /replace[_-]?with/i,
  /\breplace(?:_|-)?me\b/i, // \b so "replacement" is not a hit
  /changeme/i,
  /REPLACE_/i,
  /\b(todo|tbd)\b/i,
];

function isPlaceholder(text) {
  if (!text) return false;
  const s = String(text);
  return PLACEHOLDER_PATTERNS.some((r) => r.test(s));
}

function scanFile(filePath) {
  const content = fs.readFileSync(filePath, "utf8");
  const lines = content.split(/\r?\n/);
  const matches = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Lines that *detect* placeholders opt out with this marker.
    if (line.includes("placeholder-scan-ignore")) continue;
    for (const p of PLACEHOLDER_PATTERNS) {
      if (p.test(line)) {
        matches.push({ line: i + 1, text: line.trim() });
        break;
      }
    }
  }
  return matches;
}

function walkDir(dir, cb) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      // Tests are not production code (it.todo etc. are legitimate there).
      if (["node_modules", "dist", "tests", "__tests__", "__mocks__"].includes(ent.name)) continue;
      walkDir(full, cb);
    } else if (ent.isFile()) {
      cb(full);
    }
  }
}

function main() {
  const summary = [];

  if (fs.existsSync(ENV_FILE)) {
    const envMatches = scanFile(ENV_FILE);
    if (envMatches.length) {
      summary.push({ file: ".env", matches: envMatches });
    }
  }

  if (fs.existsSync(SRC_DIR)) {
    walkDir(SRC_DIR, (file) => {
      if (
        !file.endsWith(".ts") &&
        !file.endsWith(".js") &&
        !file.endsWith(".json")
      )
        return;
      if (/\.test\.[jt]s$/.test(file)) return;
      const matches = scanFile(file);
      if (matches.length)
        summary.push({ file: path.relative(ROOT, file), matches });
    });
  }

  if (summary.length === 0) {
    console.log("No placeholder tokens found under server/.env or server/src.");
    process.exit(0);
  }

  console.warn("\nPlaceholder tokens detected:");
  for (const s of summary) {
    console.warn(`\n- ${s.file}`);
    for (const m of s.matches.slice(0, 20)) {
      console.warn(`  L${m.line}: ${m.text}`);
    }
    if (s.matches.length > 20)
      console.warn(`  ... and ${s.matches.length - 20} more matches`);
  }

  // If critical secrets in .env appear to be placeholders, fail
  const criticalKeys = [
    "JWT_SECRET",
    "SESSION_SECRET",
    "DATABASE_URL",
    "ADMIN_KEY",
  ];
  if (fs.existsSync(ENV_FILE)) {
    const envContent = fs.readFileSync(ENV_FILE, "utf8");
    for (const k of criticalKeys) {
      const re = new RegExp(`${k}=([^\\n]*)`, "i");
      const m = envContent.match(re);
      if (m) {
        const val = (m[1] || "").trim();
        if (!val || isPlaceholder(val)) {
          console.error(
            `\nCritical env var ${k} appears missing or placeholder in server/.env — aborting (fix before production).`,
          );
          process.exit(2);
        }
      }
    }
  }

  // If we reach here, only non-critical placeholders were found
  console.warn(
    "\nNon-critical placeholder tokens were found. Review and address before production.",
  );
  process.exit(1);
}

main();
