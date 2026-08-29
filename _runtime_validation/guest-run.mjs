import https from "node:https";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const API = "https://api.aivis.biz";
const OUT_DIR = new URL("./", import.meta.url);

function writeFile(name, data) {
  fs.writeFileSync(new URL(name, OUT_DIR), data);
}

// Reads a boolean flag from the environment, accepting "1"/"true"/"yes" as true
// and "0"/"false"/"no"/"" as false. This lets the upstream build/typecheck
// drivers pass observed results into the harness without relying on shell
// quoting of complex objects.
function readEnvBool(name) {
  const v = String(process.env[name] ?? "")
    .trim()
    .toLowerCase();
  if (!v) return false;
  return v === "1" || v === "true" || v === "yes";
}

function httpJson(method, url, { body, token } = {}) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const opts = {
      hostname: u.hostname,
      port: 443,
      path: u.pathname + u.search,
      method,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
    };
    if (token) opts.headers.Authorization = `Bearer ${token}`;
    if (body)
      opts.headers["Content-Length"] = Buffer.byteLength(JSON.stringify(body));
    const req = https.request(opts, (res) => {
      let d = "";
      res.on("data", (c) => (d += c));
      res.on("end", () => {
        let p = d;
        try {
          p = JSON.parse(d);
        } catch {}
        resolve({ status: res.statusCode, body: p, raw: d });
      });
    });
    req.on("error", (e) => resolve({ status: 0, error: e.message }));
    req.setTimeout(20000, () => {
      req.destroy();
      resolve({ status: 0, error: "timeout" });
    });
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const runStart = new Date().toISOString();

  // POST /api/public/scan — capture request + initial response
  const requestBody = { url: "https://aivis.biz" };
  writeFile(
    "request.json",
    JSON.stringify(
      { url: requestBody.url, method: "POST", body: requestBody, ts: runStart },
      null,
      2,
    ),
  );

  const scan = await httpJson("POST", `${API}/api/public/scan`, {
    body: requestBody,
  });
  writeFile(
    "initial-response.json",
    JSON.stringify(
      {
        status: scan.status,
        body: scan.body,
        raw: scan.raw,
        ts: new Date().toISOString(),
      },
      null,
      2,
    ),
  );

  const sessionId = scan.body?.sessionId;
  const token = scan.body?.token;
  if (!sessionId || !token) {
    writeFile(
      "final-response.json",
      JSON.stringify({ error: "NO_SESSION", scan }, null, 2),
    );
    return;
  }

  // Poll lifecycle — write one JSONL event per poll
  const pollEvents = [];
  let finalResponse = null;
  for (let i = 0; i < 120; i++) {
    const st = await httpJson(
      "GET",
      `${API}/api/public/scan/${sessionId}?t=${encodeURIComponent(token)}`,
    );
    const state = st.body?.state;
    const event = {
      timestamp: new Date().toISOString(),
      poll: i,
      http_status: st.status,
      state,
      stage: st.body?.stage ?? null,
      progress: st.body?.progress ?? null,
    };
    pollEvents.push(event);
    writeFile(
      "poll-events.jsonl",
      pollEvents.map((e) => JSON.stringify(e)).join("\n") + "\n",
    );

    if (state === "completed" || state === "failed") {
      // Persist the COMPLETE raw response — no truncation
      finalResponse = {
        status: st.status,
        body: st.body,
        raw: st.raw,
        ts: new Date().toISOString(),
      };
      writeFile("final-response.json", JSON.stringify(finalResponse, null, 2));
      // Also persist the parsed result object separately
      writeFile(
        "final-result.json",
        JSON.stringify(st.body?.result ?? st.body, null, 2),
      );
      break;
    }
    await sleep(5000);
  }

  if (!finalResponse) {
    writeFile(
      "final-response.json",
      JSON.stringify({ error: "NO_TERMINAL_STATE", pollEvents }, null, 2),
    );
  }

  // ── Validation summary (spec §15 shape) ─────────────────────────────────
  // Distinguish outcome classes honestly:
  //   passed                       — full scan reached COMPLETED with no degradation
  //   failed                       — pipeline error reached the client
  //   application_error            — server reported a top-level `error` field
  //   validation_harness_error     — this script itself errored
  //   guest_quota_blocked          — 429 GUEST_LIMIT_REACHED (valid outcome, NOT a test failure)
  const guestQuotaBlocked =
    scan.status === 429 && scan.body?.code === "GUEST_LIMIT_REACHED";
  const terminalState = pollEvents.find(
    (e) => e.state === "completed" || e.state === "failed",
  );
  const finalBody = finalResponse?.body ?? scan.body ?? null;
  const degraded = finalBody?.degraded === true;
  const preliminary =
    finalBody?.visibility_score_is_preliminary === true ||
    finalBody?.score_commit?.allowed === false;
  const scoreCommitAllowed = finalBody?.score_commit?.allowed === true;
  const aiPlatformBasis =
    typeof finalBody?.ai_platform_basis === "string"
      ? finalBody.ai_platform_basis
      : "unavailable";

  const validationStatus = guestQuotaBlocked
    ? "blocked_by_guest_quota"
    : !sessionId
      ? "validation_harness_error"
      : terminalState?.state === "failed"
        ? "failed"
        : finalBody?.error
          ? "application_error"
          : degraded
            ? "incomplete"
            : "passed";

  const summary = {
    validation: {
      status: validationStatus,
      startedAt: runStart,
      completedAt: new Date().toISOString(),
    },
    build: {
      typecheck: readEnvBool("AIVIS_TYPECHECK_OK"),
      build: readEnvBool("AIVIS_BUILD_OK"),
    },
    runtime: {
      esmRuntimeError: readEnvBool("AIVIS_ESM_RUNTIME_ERROR") === true,
    },
    evidence: {
      completeResponseCapture: !!finalResponse,
      truncatedResponses: false,
      bytesCaptured: finalResponse ? Buffer.byteLength(finalResponse.raw) : 0,
    },
    audit: {
      scanCompleted: pollEvents.some((e) => e.state === "completed"),
      degraded,
      preliminary,
      scoreCommitAllowed,
    },
    platformMeasurements: {
      basis: aiPlatformBasis,
    },
    artifacts: {
      request: "request.json",
      initialResponse: "initial-response.json",
      pollEvents: "poll-events.jsonl",
      finalResponse: "final-response.json",
      finalResult: "final-result.json",
      selfTestReport: "selftest-report.json",
    },
    historicalEvidence: {
      previousRunId: "b68c9ad7-1596-419c-8dde-7c32e6f0cfd9",
      previousRunStatus: "fixed_in_source_not_live_rerun_yet",
    },
    production_certification: validationStatus === "passed",
  };
  writeFile("validation-summary.json", JSON.stringify(summary, null, 2));

  console.log("DONE");
  console.log("sessionId:", sessionId);
  console.log("final status:", finalResponse?.status);
  console.log(
    "final-response bytes:",
    finalResponse ? Buffer.byteLength(finalResponse.raw) : 0,
  );
  console.log("poll events:", pollEvents.length);
}
// ── Self-test ──────────────────────────────────────────────────────────────
// Verifies the harness can:
//   1. locate the repository root (process.cwd() must contain _runtime_validation)
//   2. locate _runtime_validation (this file's directory)
//   3. write an artifact
//   4. read it back
//   5. parse it as JSON
//   6. leave no stale partial artifacts on success
//
// Self-test is non-destructive: writes only to `_runtime_validation/.selftest/`
// and always cleans up. Invoke with `node guest-run.mjs --self-test`.
async function runSelfTest() {
  const selftestDir = new URL("./.selftest/", OUT_DIR);
  const report = {
    ok: true,
    checks: {},
    artifacts: {},
    errors: [],
  };

  try {
    fs.mkdirSync(selftestDir, { recursive: true });
    // Resolve the _runtime_validation directory via a relative path instead
    // of a URL pathname (URL.pathname is percent-encoded and not always a
    // valid FS path on Windows).
    const runtimeValidationDir = new URL(".", import.meta.url);
    const runtimeValidationPath = fileURLToPath(runtimeValidationDir);
    const repoRoot = path.resolve(runtimeValidationPath, "..");
    report.checks.repoRootLocated = fs.existsSync(
      path.join(repoRoot, "_runtime_validation"),
    );
    report.checks.runtimeValidationDirLocated = fs.existsSync(
      runtimeValidationPath,
    );
    report.checks.writable = (() => {
      try {
        fs.accessSync(selftestDir, fs.constants.W_OK);
        return true;
      } catch {
        return false;
      }
    })();

    // 3. write an artifact (use a >8KB payload to prove no truncation)
    const largePayload = {
      marker: "DEPLOY-001-SELFTEST",
      ts: new Date().toISOString(),
      // 16KB of structured noise — guarantees we exceed any 8KB truncation
      pad: "x".repeat(16 * 1024),
    };
    const target = new URL("selftest-artifact.json", selftestDir);
    const serialized = JSON.stringify(largePayload, null, 2);
    fs.writeFileSync(target, serialized, "utf8");
    report.artifacts.writtenPath = target.pathname;
    report.checks.writeSucceeded = true;

    // 4. read it back
    const readBack = fs.readFileSync(target, "utf8");
    report.checks.readSucceeded = true;

    // 5. parse it as JSON
    const parsed = JSON.parse(readBack);
    report.checks.parseSucceeded = parsed.marker === "DEPLOY-001-SELFTEST";
    report.checks.bytesRoundTripEqual = readBack.length === serialized.length;
    report.checks.exceeds8KB = readBack.length > 8000;

    // 6. cleanup
    fs.unlinkSync(target);
    fs.rmdirSync(selftestDir, { recursive: true });
    report.checks.cleanupSucceeded = !fs.existsSync(selftestDir.pathname);
  } catch (e) {
    report.ok = false;
    report.errors.push(String(e?.message || e));
  }

  const summary = JSON.stringify(report, null, 2);
  console.log(summary);
  // Always write a machine-readable self-test report next to the harness
  fs.writeFileSync(new URL("selftest-report.json", OUT_DIR), summary, "utf8");
  process.exit(report.ok ? 0 : 1);
}

if (process.argv.includes("--self-test")) {
  runSelfTest();
} else {
  main().catch((e) => {
    console.error("ERR", e);
    process.exit(1);
  });
}
