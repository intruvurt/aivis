#!/usr/bin/env node
import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";

const root = path.resolve(new URL(import.meta.url).pathname, "..", "..");
function run(cmd, args, opts = {}) {
  const proc = spawnSync(cmd, args, {
    stdio: ["ignore", "pipe", "pipe"],
    shell: false,
    ...opts,
  });
  return {
    status: proc.status,
    stdout: proc.stdout?.toString() || "",
    stderr: proc.stderr?.toString() || "",
  };
}

function nodeCommand() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

function scanForSecrets(dir) {
  const findings = [];
  const patterns = [
    /sk_live_[A-Za-z0-9]/,
    /sk_test_[A-Za-z0-9]/,
    /pk_live_[A-Za-z0-9]/,
    /-----BEGIN PRIVATE KEY-----/,
  ];

  function walk(p) {
    const entries = fs.readdirSync(p, { withFileTypes: true });
    for (const e of entries) {
      if (
        ["node_modules", ".git", "dist", "build", "coverage"].includes(e.name)
      )
        continue;
      const full = path.join(p, e.name);
      if (e.isDirectory()) {
        walk(full);
      } else if (e.isFile()) {
        try {
          const content = fs.readFileSync(full, "utf8");
          for (const re of patterns) {
            if (re.test(content)) {
              findings.push({
                file: path.relative(root, full),
                match: re.toString(),
              });
              break;
            }
          }
        } catch (err) {
          // ignore read errors
        }
      }
    }
  }

  walk(dir);
  return findings;
}

async function main() {
  const results = { timestamp: new Date().toISOString(), steps: [] };

  // 0. Git commit
  const git = run("git", ["rev-parse", "HEAD"]);
  results.commit = git.status === 0 ? git.stdout.trim() : null;

  // 1. Node/npm check
  results.steps.push({
    name: "node-version",
    ok: true,
    detail: process.version,
  });

  // 2. Secret scan
  const secrets = scanForSecrets(root);
  results.steps.push({
    name: "secret-scan",
    ok: secrets.length === 0,
    findings: secrets.slice(0, 20),
  });

  // 3. CI contract check (tools/check-ci-contract.mjs)
  const checkCi = run(process.execPath, [
    path.join(root, "tools", "check-ci-contract.mjs"),
  ]);
  results.steps.push({
    name: "ci-contract",
    ok: checkCi.status === 0,
    stdout: checkCi.stdout.trim(),
    stderr: checkCi.stderr.trim(),
  });

  // 4. Build shared
  const npm = nodeCommand();
  results.steps.push({ name: "build-shared", ok: null });
  const b1 = run(npm, ["run", "build:shared"], { cwd: root });
  results.steps[results.steps.length - 1].ok = b1.status === 0;
  results.steps[results.steps.length - 1].stdout = b1.stdout.slice(0, 8 * 1024);
  results.steps[results.steps.length - 1].stderr = b1.stderr.slice(0, 8 * 1024);

  // 5. Build client
  results.steps.push({ name: "build-client", ok: null });
  const b2 = run(npm, ["--prefix", "client", "run", "build"], { cwd: root });
  results.steps[results.steps.length - 1].ok = b2.status === 0;
  results.steps[results.steps.length - 1].stdout = b2.stdout.slice(0, 8 * 1024);
  results.steps[results.steps.length - 1].stderr = b2.stderr.slice(0, 8 * 1024);

  // 6. Build server
  results.steps.push({ name: "build-server", ok: null });
  const b3 = run(npm, ["--prefix", "server", "run", "build"], { cwd: root });
  results.steps[results.steps.length - 1].ok = b3.status === 0;
  results.steps[results.steps.length - 1].stdout = b3.stdout.slice(0, 8 * 1024);
  results.steps[results.steps.length - 1].stderr = b3.stderr.slice(0, 8 * 1024);

  // 7. Typecheck (root script 'typecheck' runs client+server)
  results.steps.push({ name: "typecheck", ok: null });
  const tc = run(npm, ["run", "typecheck"], { cwd: root });
  results.steps[results.steps.length - 1].ok = tc.status === 0;
  results.steps[results.steps.length - 1].stdout = tc.stdout.slice(0, 8 * 1024);
  results.steps[results.steps.length - 1].stderr = tc.stderr.slice(0, 8 * 1024);

  // 8. Server tests (may be long/run in CI)
  results.steps.push({ name: "server-tests", ok: null });
  const ts = run(npm, ["--prefix", "server", "run", "test"], { cwd: root });
  results.steps[results.steps.length - 1].ok = ts.status === 0;
  results.steps[results.steps.length - 1].stdout = ts.stdout.slice(
    0,
    16 * 1024,
  );
  results.steps[results.steps.length - 1].stderr = ts.stderr.slice(
    0,
    16 * 1024,
  );

  // 9. Migration check (presence of migrations folder)
  const migrationsDir = path.join(root, "server", "migrations");
  const hasMigrations = fs.existsSync(migrationsDir);
  results.steps.push({
    name: "migrations",
    ok: hasMigrations ? true : "no-migrations-dir",
    path: hasMigrations ? path.relative(root, migrationsDir) : null,
  });

  // Write status file
  const outDir = path.join(root, "docs");
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir);
  const outFile = path.join(outDir, "production-status.json");
  fs.writeFileSync(outFile, JSON.stringify(results, null, 2), "utf8");

  const failed =
    results.steps.some((s) => s.ok === false) ||
    secrets.length > 0 ||
    checkCi.status !== 0;
  console.log(
    `Production verification complete. Status file: ${path.relative(root, outFile)}`,
  );
  if (failed) {
    console.error(
      "One or more checks failed. See docs/production-status.json for details.",
    );
    process.exit(2);
  }
  console.log("All checks passed.");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
