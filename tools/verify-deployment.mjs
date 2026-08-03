/**
 * verify-deployment.mjs
 *
 * Post-deploy verification suite. Runs all 5 production gates and writes a
 * timestamped baseline artifact to tools/output/deployment-baseline-<ts>.json.
 *
 * Usage:
 *   AIVIS_API_URL=https://api.aivis.biz node tools/verify-deployment.mjs
 *
 * Optional env vars:
 *   DATABASE_URL   → enables Gates 3 (lifecycle) and 4 (migration drift)
 *   AIVIS_API_URL  → API host (default: http://localhost:3000)
 *
 * Exit codes:
 *   0  all gates passed
 *   1  one or more gates failed (details printed inline)
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const API_URL = (process.env.AIVIS_API_URL || "https://api.aivis.biz").replace(
  /\/$/,
  "",
);
const HAS_DB = Boolean(process.env.DATABASE_URL);

// ── Helpers ───────────────────────────────────────────────────────────────────

const PASS = "\x1b[32mPASS\x1b[0m";
const FAIL = "\x1b[31mFAIL\x1b[0m";

function log(status, gate, detail) {
  console.log(`${status} [Gate ${gate}] ${detail}`);
}

async function fetchJSON(url, gate, label) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    const text = await res.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
    return { ok: res.ok, status: res.status, body, url };
  } catch (err) {
    return { ok: false, status: 0, body: null, url, error: err.message };
  }
}

function spawnCheck(label, cmd, args, env = {}) {
  const result = spawnSync(cmd, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    encoding: "utf8",
    stdio: "pipe",
  });
  const stdout = (result.stdout || "").trim();
  const stderr = (result.stderr || "").trim();
  const ok = result.status === 0;
  return { ok, stdout, stderr, exitCode: result.status };
}

// ── Gate results accumulator ──────────────────────────────────────────────────

const gates = [];

function record(gateNum, name, ok, detail, data = {}) {
  gates.push({ gate: gateNum, name, ok, detail, ...data });
  log(ok ? PASS : FAIL, gateNum, `${name}: ${detail}`);
}

// ── Gate 1 — Health ───────────────────────────────────────────────────────────

console.log(`\n[verify-deployment] API: ${API_URL}`);
console.log(
  `[verify-deployment] DATABASE_URL: ${HAS_DB ? "set" : "not set (Gates 3+4 skipped)"}\n`,
);

{
  const url = `${API_URL}/api/health`;
  const { ok, status, body, error } = await fetchJSON(url, 1, "Health");

  if (!ok || error) {
    record(
      1,
      "Health",
      false,
      error ? `fetch error: ${error}` : `HTTP ${status}`,
      { url, response: body },
    );
  } else if (body?.status !== "ok") {
    record(1, "Health", false, `status=${body?.status} (expected ok)`, {
      url,
      response: body,
    });
  } else {
    record(1, "Health", true, `status=ok db=${body?.db ?? "unknown"}`, {
      url,
      response: body,
    });
  }
}

// ── Gate 2 — Pricing contract ─────────────────────────────────────────────────

{
  const url = `${API_URL}/api/payment/pricing`;
  const { ok, status, body, error } = await fetchJSON(url, 2, "Pricing");

  if (!ok || error) {
    record(
      2,
      "Pricing contract",
      false,
      error ? `fetch error: ${error}` : `HTTP ${status}`,
      { url },
    );
  } else {
    const tiers = body?.tiers ?? [];
    const tierKeys = tiers.map((t) => t.key);
    const REQUIRED_TIERS = [
      "observer",
      "starter",
      "alignment",
      "signal",
      "scorefix",
    ];
    const REQUIRED_MODELS = ["free", "subscription", "one_time"];

    const missingTiers = REQUIRED_TIERS.filter((k) => !tierKeys.includes(k));
    const invalidModels = tiers
      .filter((t) => !REQUIRED_MODELS.includes(t.billingModel))
      .map((t) => `${t.key}:${t.billingModel}`);

    // observer must be free, scorefix must be one_time
    const observerFree =
      tiers.find((t) => t.key === "observer")?.billingModel === "free";
    const scorefixOneTime =
      tiers.find((t) => t.key === "scorefix")?.billingModel === "one_time";
    // starter must have monthly pricing
    const starterMonthly =
      tiers.find((t) => t.key === "starter")?.pricing?.monthly?.amount > 0;

    const issues = [
      ...(missingTiers.length
        ? [`missing tiers: ${missingTiers.join(",")}`]
        : []),
      ...(invalidModels.length
        ? [`invalid billingModel: ${invalidModels.join(",")}`]
        : []),
      ...(!observerFree ? ["observer not free"] : []),
      ...(!scorefixOneTime ? ["scorefix not one_time"] : []),
      ...(!starterMonthly ? ["starter monthly price missing"] : []),
    ];

    if (issues.length) {
      record(2, "Pricing contract", false, issues.join("; "), {
        url,
        tierKeys,
      });
    } else {
      record(
        2,
        "Pricing contract",
        true,
        `${tiers.length} tiers verified (${tierKeys.join(", ")})`,
        {
          url,
          tierKeys,
          starterMonthlyUsd: tiers.find((t) => t.key === "starter")?.pricing
            ?.monthly?.amount,
        },
      );
    }
  }
}

// ── Gate 3 — Paid-job lifecycle (requires DATABASE_URL) ──────────────────────

if (HAS_DB) {
  const result = spawnCheck("Lifecycle", "node", [
    "--loader",
    "ts-node/esm",
    "server/tools/paid-job-lifecycle-test.ts",
  ]);

  // Fallback: try tsx (preferred) if ts-node fails
  const result2 = result.ok
    ? result
    : spawnCheck(
        "Lifecycle",
        process.platform === "win32" ? "npx.cmd" : "npx",
        ["tsx", "server/tools/paid-job-lifecycle-test.ts"],
      );

  const chosen = result.ok ? result : result2;
  if (chosen.ok) {
    const lastLine = chosen.stdout.split("\n").filter(Boolean).pop() ?? "";
    record(3, "Paid-job lifecycle", true, lastLine, {
      exitCode: chosen.exitCode,
    });
  } else {
    const errLine = (chosen.stderr || chosen.stdout)
      .split("\n")
      .filter(Boolean)
      .slice(-3)
      .join(" | ");
    record(
      3,
      "Paid-job lifecycle",
      false,
      `exit ${chosen.exitCode}: ${errLine}`,
    );
  }
} else {
  record(3, "Paid-job lifecycle", true, "SKIPPED (no DATABASE_URL)");
}

// ── Gate 4 — Migration integrity (requires DATABASE_URL) ─────────────────────

if (HAS_DB) {
  const result = spawnCheck(
    "Migration",
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["tsx", "server/tools/check-migration-integrity.ts"],
  );

  if (result.ok) {
    const lastLine = result.stdout.split("\n").filter(Boolean).pop() ?? "";
    record(4, "Migration integrity", true, lastLine, {
      exitCode: result.exitCode,
    });
  } else {
    const errLine = (result.stderr || result.stdout)
      .split("\n")
      .filter(Boolean)
      .slice(-3)
      .join(" | ");
    record(
      4,
      "Migration integrity",
      false,
      `exit ${result.exitCode}: ${errLine}`,
    );
  }
} else {
  record(4, "Migration integrity", true, "SKIPPED (no DATABASE_URL)");
}

// ── Gate 5 — Shared runtime contract ─────────────────────────────────────────

{
  const result = spawnCheck("SharedContract", "node", [
    "tools/check-shared-runtime-contract.mjs",
  ]);

  if (result.ok) {
    const msg = result.stdout.trim().split("\n").pop() ?? "ok";
    record(5, "Shared runtime contract", true, msg);
  } else {
    const errLine = (result.stderr || result.stdout)
      .split("\n")
      .filter(Boolean)
      .slice(-3)
      .join(" | ");
    record(5, "Shared runtime contract", false, errLine);
  }
}

// ── Baseline artifact ─────────────────────────────────────────────────────────

const passed = gates.filter((g) => g.ok).length;
const failed = gates.filter((g) => !g.ok).length;
const skipped = gates.filter(
  (g) => g.ok && g.detail?.startsWith("SKIPPED"),
).length;

const baseline = {
  timestamp: new Date().toISOString(),
  commit: (() => {
    const r = spawnSync("git", ["rev-parse", "--short", "HEAD"], {
      encoding: "utf8",
      cwd: ROOT,
    });
    return (r.stdout || "").trim() || "unknown";
  })(),
  apiUrl: API_URL,
  dbConnected: HAS_DB,
  summary: { total: gates.length, passed, failed, skipped },
  gates,
};

const outDir = path.join(ROOT, "tools", "output");
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, `deployment-baseline-${Date.now()}.json`);
fs.writeFileSync(outFile, JSON.stringify(baseline, null, 2));

// ── Final summary ─────────────────────────────────────────────────────────────

console.log(`\n${"─".repeat(60)}`);
console.log(
  `[verify-deployment] ${passed}/${gates.length} gates passed  (${skipped} skipped, ${failed} failed)`,
);
console.log(`[verify-deployment] Baseline → ${path.relative(ROOT, outFile)}`);
console.log(`[verify-deployment] Commit   → ${baseline.commit}`);
if (failed > 0) {
  console.error(
    `\n[verify-deployment] ✗ ${failed} gate(s) failed — deployment NOT verified`,
  );
  process.exit(1);
} else {
  console.log(`\n[verify-deployment] ✓ All gates passed — deployment verified`);
}
