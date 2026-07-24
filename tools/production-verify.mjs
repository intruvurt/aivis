#!/usr/bin/env node
import { spawnSync, spawn } from "child_process";
import fs from "fs";
import path from "path";

// Deterministic production build gate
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
  const results = {
    timestamp: new Date().toISOString(),
    commit: null,
    node: process.version,
    checks: [],
  };

  // commit
  const git = run("git", ["rev-parse", "HEAD"]);
  results.commit = git.status === 0 ? git.stdout.trim() : null;

  // helper to push structured checks
  function pushCheck(id, status, reason, evidence = {}) {
    results.checks.push({ id, status, reason, evidence });
  }

  // Secret scan
  // Run the enhanced secret scanner in strict+json mode and capture structured output
  try {
    const sc = run(process.execPath, [
      path.join(root, "tools", "secret-scan.mjs"),
      "--strict-allowlist",
      "--json",
    ]);
    if (sc.status !== 0) {
      // try to parse JSON output if present
      try {
        const parsed = JSON.parse(sc.stdout || sc.stderr || "{}");
        pushCheck("secret-scan", "FAIL", "Secret scan found issues", {
          parsed,
        });
      } catch (e) {
        pushCheck("secret-scan", "FAIL", "Secret scan failed or found issues", {
          stdout: sc.stdout.slice(0, 8 * 1024),
          stderr: sc.stderr.slice(0, 8 * 1024),
        });
      }
    } else {
      // success, try parse
      try {
        const parsed = JSON.parse(sc.stdout || "{}");
        pushCheck("secret-scan", "PASS", "Secret scan passed", { parsed });
      } catch (e) {
        pushCheck("secret-scan", "PASS", "Secret scan passed (no JSON)", {});
      }
    }
  } catch (e) {
    pushCheck("secret-scan", "BLOCKED", "Secret scan invocation failed", {
      error: String(e),
    });
  }

  // CI contract
  const checkCi = run(process.execPath, [
    path.join(root, "tools", "check-ci-contract.mjs"),
  ]);
  if (checkCi.status !== 0) {
    pushCheck("ci-contract", "FAIL", "CI contract check failed", {
      stdout: checkCi.stdout,
      stderr: checkCi.stderr,
    });
  } else {
    pushCheck("ci-contract", "PASS", "CI contract verified", {
      stdout: checkCi.stdout,
    });
  }

  const npm = nodeCommand();

  // Build shared
  const b1 = run(npm, ["run", "build:shared"], { cwd: root });
  pushCheck(
    "build-shared",
    b1.status === 0 ? "PASS" : "FAIL",
    b1.status === 0 ? "Built shared" : "Shared build failed",
    {
      stdout: b1.stdout.slice(0, 8 * 1024),
      stderr: b1.stderr.slice(0, 8 * 1024),
    },
  );

  // Build client
  const b2 = run(npm, ["--prefix", "client", "run", "build"], { cwd: root });
  pushCheck(
    "build-client",
    b2.status === 0 ? "PASS" : "FAIL",
    b2.status === 0 ? "Client build passed" : "Client build failed",
    {
      stdout: b2.stdout.slice(0, 8 * 1024),
      stderr: b2.stderr.slice(0, 8 * 1024),
    },
  );

  // Build server
  const b3 = run(npm, ["--prefix", "server", "run", "build"], { cwd: root });
  pushCheck(
    "build-server",
    b3.status === 0 ? "PASS" : "FAIL",
    b3.status === 0 ? "Server build passed" : "Server build failed",
    {
      stdout: b3.stdout.slice(0, 8 * 1024),
      stderr: b3.stderr.slice(0, 8 * 1024),
    },
  );

  // Typecheck
  const tc = run(npm, ["run", "typecheck"], { cwd: root });
  pushCheck(
    "typecheck",
    tc.status === 0 ? "PASS" : "FAIL",
    tc.status === 0 ? "Typecheck passed" : "Typecheck failed",
    {
      stdout: tc.stdout.slice(0, 8 * 1024),
      stderr: tc.stderr.slice(0, 8 * 1024),
    },
  );

  // Route collision detection
  try {
    const routes = {};
    function scanRoutes(p) {
      const entries = fs.readdirSync(p, { withFileTypes: true });
      for (const e of entries) {
        if (e.isDirectory()) scanRoutes(path.join(p, e.name));
        else if (e.isFile() && e.name.endsWith(".ts")) {
          const content = fs.readFileSync(path.join(p, e.name), "utf8");
          const re = /\.(get|post|put|delete)\s*\(\s*['"`]([^'"`]+)['"`]/g;
          let m;
          while ((m = re.exec(content))) {
            const method = m[1].toUpperCase();
            const route = m[2];
            const key = `${method} ${route}`;
            routes[key] = routes[key] || [];
            routes[key].push(path.relative(root, path.join(p, e.name)));
          }
        }
      }
    }
    const routesDir = path.join(root, "server", "src");
    if (fs.existsSync(routesDir)) scanRoutes(routesDir);
    const duplicates = Object.entries(routes)
      .filter(([, files]) => files.length > 1)
      .map(([route, files]) => ({ route, files }));
    if (duplicates.length > 0) {
      pushCheck("route-collision", "FAIL", "Duplicate routes detected", {
        duplicates,
      });
    } else {
      pushCheck("route-collision", "PASS", "No duplicate routes found");
    }
  } catch (err) {
    pushCheck("route-collision", "BLOCKED", "Route scan failed", {
      error: String(err),
    });
  }

  // Env contract: read server/.env.example and require critical keys
  try {
    const envExample = path.join(root, "server", ".env.example");
    const critical = [
      "DB",
      "DATABASE",
      "REDIS",
      "STRIPE",
      "JWT",
      "API_KEY",
      "SECRET",
    ];
    const envChecks = [];
    if (fs.existsSync(envExample)) {
      const content = fs.readFileSync(envExample, "utf8");
      const keys = Array.from(
        new Set(
          (content.match(/^\\s*([A-Z0-9_]+)\\s*=/gm) || []).map((l) =>
            l.replace(/\\s*=.*/, "").trim(),
          ),
        ),
      );
      for (const k of keys) {
        const isCritical = critical.some((c) => k.includes(c));
        const present = !!process.env[k];
        envChecks.push({ key: k, required: isCritical, present });
      }
      // summarize
      const missingCritical = envChecks.filter((c) => c.required && !c.present);
      if (missingCritical.length > 0) {
        pushCheck(
          "env-contract",
          "BLOCKED",
          "Missing critical environment variables",
          { missing: missingCritical.slice(0, 20) },
        );
      } else {
        pushCheck(
          "env-contract",
          "PASS",
          "Environment contract satisfied for critical keys",
          { checked: envChecks.length },
        );
      }
    } else {
      pushCheck("env-contract", "SKIP", "No server/.env.example found", {});
    }
  } catch (err) {
    pushCheck("env-contract", "BLOCKED", "Env contract check failed", {
      error: String(err),
    });
  }

  // Health check: try to start built server and poll /health and /ready
  const serverEntry = path.join(
    root,
    "server",
    "dist",
    "server",
    "src",
    "server.js",
  );
  if (!fs.existsSync(serverEntry)) {
    pushCheck("runtime-health", "BLOCKED", "Built server entry not found", {
      expected: serverEntry,
    });
  } else {
    // start server process
    const port = 4001;
    const proc = spawn(process.execPath, [serverEntry], {
      env: {
        ...process.env,
        PORT: String(port),
        NODE_ENV: "test",
        ALLOW_TEST_TIER_OVERRIDE: "true",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let started = false;
    const startTime = Date.now();
    const deadline = startTime + 15_000;

    function httpGet(p) {
      return new Promise((resolve) => {
        const http = require("http");
        const req = http.get(
          { hostname: "127.0.0.1", port, path: p, timeout: 2000 },
          (res) => {
            resolve({ status: res.statusCode });
          },
        );
        req.on("error", (e) => resolve({ error: String(e) }));
        req.on("timeout", () => {
          req.destroy();
          resolve({ error: "timeout" });
        });
      });
    }

    while (Date.now() < deadline) {
      // check /health
      // eslint-disable-next-line no-await-in-loop
      // wait 500ms then probe
      // eslint-disable-next-line no-await-in-loop
      await new Promise((r) => setTimeout(r, 500));
      // eslint-disable-next-line no-await-in-loop
      const h = await httpGet("/health");
      if (h && h.status === 200) {
        started = true;
        break;
      }
    }

    if (!started) {
      // capture some logs
      const out = proc.stdout.read?.() || "";
      const err = proc.stderr.read?.() || "";
      pushCheck(
        "runtime-health",
        "BLOCKED",
        "Server did not respond on /health in time",
        {
          stdout: String(out).slice(0, 8 * 1024),
          stderr: String(err).slice(0, 8 * 1024),
        },
      );
      try {
        proc.kill();
      } catch (e) {}
    } else {
      // verify /ready as well
      const ready = await (async () => {
        const r = await httpGet("/ready");
        return r;
      })();
      if (ready && ready.status === 200) {
        pushCheck(
          "runtime-health",
          "PASS",
          "Server responded to /health and /ready",
          {},
        );
      } else {
        pushCheck(
          "runtime-health",
          "FAIL",
          "Server responded to /health but /ready failed",
          { ready },
        );
      }
      try {
        proc.kill();
      } catch (e) {}
    }
  }

  // Server tests (run but mark as PASS/FAIL)
  const ts = run(npm, ["--prefix", "server", "run", "test"], { cwd: root });
  pushCheck(
    "server-tests",
    ts.status === 0 ? "PASS" : "FAIL",
    ts.status === 0 ? "Server tests passed" : "Server tests failed",
    {
      stdout: ts.stdout.slice(0, 16 * 1024),
      stderr: ts.stderr.slice(0, 16 * 1024),
    },
  );

  // Migration check
  const migrationsDir = path.join(root, "server", "migrations");
  pushCheck(
    "migrations",
    fs.existsSync(migrationsDir) ? "PASS" : "SKIP",
    fs.existsSync(migrationsDir)
      ? "Migrations folder exists"
      : "No migrations dir",
  );

  // write artifact
  const outDir = path.join(root, "docs");
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir);
  const outFile = path.join(outDir, "production-status.json");
  fs.writeFileSync(outFile, JSON.stringify(results, null, 2), "utf8");

  // Evaluate final status: any FAIL -> exit 2; any BLOCKED -> exit 3
  const hasFail = results.checks.some((c) => c.status === "FAIL");
  const hasBlocked = results.checks.some((c) => c.status === "BLOCKED");
  console.log(
    `Production verification complete. Status file: ${path.relative(root, outFile)}`,
  );
  if (hasFail) {
    console.error(
      "One or more checks failed. See docs/production-status.json for details.",
    );
    process.exit(2);
  }
  if (hasBlocked) {
    console.error(
      "One or more checks blocked (environment or runtime). See docs/production-status.json for details.",
    );
    process.exit(3);
  }
  console.log("All checks passed.");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
