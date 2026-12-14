#!/usr/bin/env node
// Dependency tree audit: runs `npm ls --workspaces --all` and fails on any
// problem npm reports (missing deps, invalid versions, unmet peers) except the
// known, reviewed ones listed below. New problems fail the build.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";

// Each entry: regex over npm's problem string, and why it is tolerated.
const KNOWN_PROBLEMS = [
  {
    re: /^invalid: (third-party-web|legacy-javascript)@\S+ /,
    why: '@paulirish/trace_engine (via lighthouse) declares these as "latest"; npm ls marks the locked version invalid as soon as a newer one is published.',
  },
  {
    re: /^invalid: @img\/sharp-wasm32@0\.35\.4 /,
    why: "optional wasm build of sharp; sharp pins 0.34.5 but the lockfile resolved 0.35.4. Unused on Linux/Windows x64 runtimes.",
  },
  {
    re: /^invalid: brace-expansion@(5\.0\.9|1\.1\.18) /,
    why: 'root "overrides" forces brace-expansion ^2.1.4, but the lockfile still holds these two copies. Regenerating the lockfile should clear it.',
  },
];

const result = spawnSync(
  npmCmd,
  ["ls", "--workspaces", "--all", "--json", "--ignore-scripts"],
  {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
    maxBuffer: 256 * 1024 * 1024,
  },
);

let problems;
try {
  problems = JSON.parse(result.stdout || "{}").problems ?? [];
} catch (err) {
  console.error("[peer-audit] could not parse `npm ls --json` output:", err?.message ?? err);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exit(1);
}

const known = [];
const unknown = [];
for (const p of problems) {
  const match = KNOWN_PROBLEMS.find((k) => k.re.test(p));
  (match ? known : unknown).push({ p, why: match?.why });
}

for (const { p, why } of known) console.warn(`[peer-audit] known: ${p}\n             (${why})`);

if (unknown.length > 0) {
  console.error(`[peer-audit] FAIL: ${unknown.length} dependency problem(s):`);
  for (const { p } of unknown) console.error(`  - ${p}`);
  process.exit(1);
}

console.log(`[peer-audit] OK — no new dependency problems (${known.length} known, reviewed).`);
