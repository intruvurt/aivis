#!/usr/bin/env node
import { spawnSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Deterministic production build gate
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
function run(cmd, args, opts = {}) {
  const proc = spawnSync(cmd, args, {
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
    ...opts,
  });
  return {
    status: proc.status,
    stdout: proc.stdout?.toString() || "",
    stderr: proc.stderr?.toString() || "",
    error: proc.error ? String(proc.error.message || proc.error) : null,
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
    new RegExp(["-----BEGIN", " PRIVATE KEY-----"].join("")),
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
  // Run the enhanced secret scanner in strict+json mode and capture structured output.
  // Persist raw scanner output under docs/security/ for forensic evidence and stable schema
  try {
    // Determine strict activation precedence for the scanner:
    // 1. PROD_VERIFY_STRICT env (operator override)
    // 2. SECRET_SCAN_STRICT env
    // 3. Policy requireStrictCiScan + CI
    const policyPath = path.join(root, "tools", "secret-scan-policy.json");
    let policy = null;
    if (fs.existsSync(policyPath)) {
      try {
        policy = JSON.parse(fs.readFileSync(policyPath, "utf8"));
      } catch (e) {
        // leave policy null; secret-scan itself will fail-closed if malformed
      }
    }

    const envStrict =
      (process.env.SECRET_SCAN_STRICT || "").toLowerCase() === "1" ||
      (process.env.SECRET_SCAN_STRICT || "").toLowerCase() === "true";
    const opStrict =
      (process.env.PROD_VERIFY_STRICT || "").toLowerCase() === "1" ||
      (process.env.PROD_VERIFY_STRICT || "").toLowerCase() === "true";
    const policyRequires = !!(
      policy &&
      policy.requireStrictCiScan &&
      process.env.CI
    );
    const strictArg = opStrict || envStrict || policyRequires;

    const scannerArgs = [path.join(root, "tools", "secret-scan.mjs"), "--json"];
    let strictActivation = null;
    if (opStrict) {
      scannerArgs.unshift("--strict-allowlist");
      strictActivation = "operator(PROD_VERIFY_STRICT)";
    } else if (envStrict) {
      scannerArgs.unshift("--strict-allowlist");
      strictActivation = "env(SECRET_SCAN_STRICT)";
    } else if (policyRequires) {
      scannerArgs.unshift("--strict-allowlist");
      strictActivation = "policy(requireStrictCiScan)+CI";
    } else {
      strictActivation = "none";
    }

    pushCheck(
      "secret-scan-strict-mode",
      "INFO",
      "Secret-scan strict mode activation",
      {
        activation: strictActivation,
        opStrict: !!opStrict,
        envStrict: !!envStrict,
        policyRequires: !!policyRequires,
      },
    );

    const sc = run(process.execPath, scannerArgs);

    const secDir = path.join(root, "docs", "security");
    if (!fs.existsSync(secDir)) fs.mkdirSync(secDir, { recursive: true });
    const ts = new Date().toISOString().replace(/[:.]/g, "-");
    const rawFile = path.join(secDir, `secret-scan-raw-${ts}.log`);
    fs.writeFileSync(
      rawFile,
      `STDOUT:\n${sc.stdout}\n\nSTDERR:\n${sc.stderr}\n`,
      "utf8",
    );

    // Helper to push normalized scanner check with stable schema version
    function pushScannerCheck(status, reason, parsedEvidence = null) {
      // normalize findings into stable schema
      let findings = [];
      if (parsedEvidence && Array.isArray(parsedEvidence.findings)) {
        for (const vf of parsedEvidence.findings) {
          const file = vf.file || vf.filename || null;
          if (Array.isArray(vf.findings)) {
            for (const f of vf.findings) {
              findings.push({
                file,
                rule: f.rule || null,
                severity: f.severity || null,
                confidence: f.confidence || null,
                remediation: f.remediation || null,
                value: f.value || null,
              });
            }
          }
        }
      }

      const checkObj = {
        check: "secret-scan",
        id: "secret-scan",
        status,
        reason,
        tool: "secret-scan",
        version: 1,
        findings,
        raw: path.relative(root, rawFile),
      };
      if (parsedEvidence) checkObj.parsed = parsedEvidence;
      results.checks.push(checkObj);
    }

    // Interpret exit codes and JSON payloads carefully:
    // - tool unavailable (ENOENT): spawnSync would have thrown earlier; treat as BLOCKED
    // - any non-zero exit -> FAIL (security scanner failure must fail release)
    // - zero exit with parsed.status === 'ok' -> PASS
    // - zero exit with parsed.status === 'failed' -> FAIL

    let parsed = null;
    try {
      parsed = JSON.parse(sc.stdout || sc.stderr || "null");
    } catch (e) {
      parsed = null;
    }

    if (sc.status === 0) {
      if (parsed && parsed.status === "ok") {
        pushScannerCheck("PASS", "Secret scan passed", parsed);
      } else if (parsed && parsed.status === "failed") {
        pushScannerCheck("FAIL", "Secret scan found issues", parsed);
      } else if (parsed && parsed.findings) {
        // defensive: parser provided findings
        pushScannerCheck("FAIL", "Secret scan returned findings", parsed);
      } else {
        // No structured JSON but exit 0 — treat as PASS but record raw output
        pushScannerCheck("PASS", "Secret scan passed (no structured JSON)");
      }
    } else {
      // Non-zero exit -> FAIL. Parse JSON if available for structured findings.
      if (parsed) {
        pushScannerCheck(
          "FAIL",
          "Secret scan failed with findings or error",
          parsed,
        );
      } else {
        pushScannerCheck(
          "FAIL",
          "Secret scan process exited with non-zero status or errored",
          {
            stdout: sc.stdout.slice(0, 8 * 1024),
            stderr: sc.stderr.slice(0, 8 * 1024),
          },
        );
      }
    }
  } catch (e) {
    // If the tool binary is missing or spawn failed in a way we can detect, mark BLOCKED.
    // Otherwise default to FAIL to avoid silently allowing releases when security tooling is unreliable.
    const errMsg = String(e || "");
    if (/ENOENT/.test(errMsg) || /spawnSync/.test(errMsg)) {
      pushCheck("secret-scan", "BLOCKED", "Secret scanner unavailable", {
        error: errMsg,
      });
    } else {
      pushCheck("secret-scan", "FAIL", "Secret scanner crashed", {
        error: errMsg,
      });
    }
  }

  // Archive stale security artifacts older than 30 days into docs/archive/incidents to avoid confusion
  try {
    const archiveDir = path.join(root, "docs", "archive", "incidents");
    if (!fs.existsSync(archiveDir))
      fs.mkdirSync(archiveDir, { recursive: true });
    const secDir = path.join(root, "docs", "security");
    if (fs.existsSync(secDir)) {
      const files = fs.readdirSync(secDir);
      const now = Date.now();
      for (const f of files) {
        const p = path.join(secDir, f);
        try {
          const st = fs.statSync(p);
          const ageDays = (now - st.mtimeMs) / (1000 * 60 * 60 * 24);
          if (ageDays > 30) {
            const dest = path.join(archiveDir, `${f}`);
            fs.renameSync(p, dest);
          }
        } catch (e) {
          // ignore per-file errors
        }
      }
    }
  } catch (e) {
    // non-fatal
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

  // Migration integrity
  const mig = run(npm, ["--prefix", "server", "run", "check:migration"], {
    cwd: root,
  });
  pushCheck(
    "migration-check",
    mig.status === 0 ? "PASS" : "FAIL",
    mig.status === 0
      ? "Migration integrity check passed"
      : "Migration integrity check failed",
    {
      stdout: mig.stdout.slice(0, 8 * 1024),
      stderr: mig.stderr.slice(0, 8 * 1024),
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

  // Proof tests: customer-facing boundary and trust contracts
  const proofTests = [
    "server/src/tests/tenantIsolationRoutes.test.ts",
    "server/src/tests/auditResponseAncestry.test.ts",
    "server/src/tests/routeProtectionMatrix.test.ts",
    "server/src/tests/analyticsGatewayRoutes.test.ts",
    "server/src/tests/billingPlans.test.ts",
    "server/src/tests/stripeWebhookLedger.test.ts",
    "server/src/tests/queueObservability.test.ts",
    "server/src/tests/auditFlowTierContract.test.ts",
  ];
  const pt = run(
    npm,
    ["--prefix", "server", "run", "test", "--", ...proofTests],
    { cwd: root },
  );
  pushCheck(
    "proof-tests",
    pt.status === 0 ? "PASS" : "FAIL",
    pt.status === 0
      ? "Production proof tests passed"
      : "Production proof tests failed",
    {
      stdout: pt.stdout.slice(0, 8 * 1024),
      stderr: pt.stderr.slice(0, 8 * 1024),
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

  // Optional Docker build gate. Local environments may skip this when Docker is unavailable.
  const dockerGateEnabled = (
    process.env.PROD_VERIFY_DOCKER ||
    process.env.CI ||
    ""
  ).toLowerCase();
  if (dockerGateEnabled === "1" || dockerGateEnabled === "true") {
    const docker = run(
      "docker",
      ["build", "-t", "aivis-production-verify", "."],
      { cwd: root },
    );
    pushCheck(
      "docker-build",
      docker.status === 0 ? "PASS" : "FAIL",
      docker.status === 0 ? "Docker build passed" : "Docker build failed",
      {
        stdout: docker.stdout.slice(0, 8 * 1024),
        stderr: docker.stderr.slice(0, 8 * 1024),
      },
    );
  } else {
    pushCheck(
      "docker-build",
      "SKIP",
      "Docker build gate skipped (set PROD_VERIFY_DOCKER=1 or run in CI to enable)",
      {},
    );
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
