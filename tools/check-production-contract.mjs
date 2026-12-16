#!/usr/bin/env node
import fs from "fs/promises";
import path from "path";
import { pathToFileURL } from "url";
import crypto from "crypto";

const root = process.cwd();

function log(...args) {
  console.log("[check-production-contract]", ...args);
}

async function exists(p) {
  try {
    const s = await fs.stat(p);
    return s.isFile() || s.isDirectory();
  } catch (e) {
    return false;
  }
}

async function fileExists(p) {
  try {
    const s = await fs.stat(p);
    return s.isFile();
  } catch (e) {
    return false;
  }
}

async function checkSharedArtifact() {
  const sharedDist = path.join(root, "shared", "dist", "index.js");
  const sharedPkg = path.join(root, "shared", "package.json");

  log("Checking shared artifact...");
  if (!(await fileExists(sharedDist))) {
    throw new Error(`Missing shared artifact: ${sharedDist}`);
  }

  if (!(await fileExists(sharedPkg))) {
    throw new Error(`Missing shared package.json: ${sharedPkg}`);
  }

  const pkgRaw = await fs.readFile(sharedPkg, "utf8");
  let pkg;
  try {
    pkg = JSON.parse(pkgRaw);
  } catch (e) {
    throw new Error("Invalid JSON in shared/package.json");
  }

  // If exports specified, ensure it resolves to dist/index.js (or contains it)
  if (pkg.exports) {
    const exportsStr = JSON.stringify(pkg.exports);
    if (
      !exportsStr.includes("./dist/index.js") &&
      !exportsStr.includes("./dist/index.mjs")
    ) {
      throw new Error(
        "shared/package.json exports does not point to ./dist/index.js",
      );
    }
  }

  log("Shared artifact OK");
  // compute SHA256 of shared/dist/index.js for later comparison with Docker image
  try {
    const buf = await fs.readFile(sharedDist);
    const hash = crypto.createHash("sha256").update(buf).digest("hex");
    const outPath = path.join(root, "tools", "shared-dist-index.sha256");
    await fs.writeFile(outPath, hash, "utf8");
    log("Wrote shared dist hash to", outPath);
  } catch (e) {
    throw new Error("Failed to compute/write shared dist SHA256: " + e.message);
  }
}

async function checkSharedExports() {
  log("Checking shared package runtime exports (static inspection)...");
  // The shared dist/index.js uses `export * from "./sub.js"` re-exports so all
  // symbols live in sub-files. Scan ALL files in shared/dist/ (it's small) and
  // collect every exported name via regex. Never import anything dynamically.
  const sharedDist = path.join(root, "shared", "dist");
  if (!(await exists(sharedDist))) {
    throw new Error("shared/dist directory not found");
  }

  const exported = new Set();
  const walkShared = async (d) => {
    const entries = await fs
      .readdir(d, { withFileTypes: true })
      .catch(() => []);
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        await walkShared(p);
        continue;
      }
      if (!e.isFile() || (!p.endsWith(".js") && !p.endsWith(".mjs"))) continue;
      const txt = await fs.readFile(p, "utf8").catch(() => "");
      for (const m of txt.matchAll(
        /export\s+(?:function|const|let|var|class|async function)\s+(\w+)/g,
      ))
        exported.add(m[1]);
      for (const m of txt.matchAll(/export\s*\{([^}]+)\}/g))
        m[1].split(",").forEach((s) => {
          const name = s
            .trim()
            .replace(/\s+as\s+.*$/, "")
            .trim();
          if (name && name !== "*") exported.add(name);
        });
      for (const m of txt.matchAll(/exports\.(\w+)\s*=/g)) exported.add(m[1]);
      for (const m of txt.matchAll(
        /Object\.defineProperty\(exports,\s*["'](\w+)["']/g,
      ))
        exported.add(m[1]);
    }
  };
  await walkShared(sharedDist);

  const required = [
    // Core tier / billing surface — verified missing in Railway crash 2026-07-14
    "TOOL_CREDIT_COSTS",
    "MILESTONES",
    "uiTierFromCanonical",
    "TIER_LIMITS",
    "CANONICAL_TIERS",
    "TRIAL_LIMIT_MODIFIER",
    "TIER_HIERARCHY",
    "UI_DISPLAY_NAMES",
    "getTierDisplayName",
    "getTierLimitsForUser",
    "getTierLimits",
    // Billing / pricing constants
    "PRICING",
    "CANONICAL_TIER_PRICING",
    "CANONICAL_BILLING_PLANS",
    "BILLING_FEATURE_REQUIRED_PLAN",
    "WEBHOOK_EVENT_TYPES",
    "hasPlanFeature",
    "findPlanByStripePriceId",
    "getPlanPriceId",
    // Forensic + scheduling constants
    "META_TAG_CHAR_REQUIREMENTS",
    "CITATION_PRESET_HOURS",
    // Dataset pipeline
    "DATASET_VERTICALS",
  ];
  const missing = required.filter((n) => !exported.has(n));

  // Regression guard: every runtime JS export that has a companion .ts file
  // in shared/src/ must also produce a .d.ts in shared/dist/types/src/.
  // This catches the exact failure mode where milestones.js had no .ts companion
  // and tsc failed with TS7016 in the Docker clean build.
  const runtimeDeclarationChecks = ["milestones", "toolCredits"];
  const missingDeclarations = [];
  for (const base of runtimeDeclarationChecks) {
    const dtsPath = path.join(
      root,
      "shared",
      "dist",
      "types",
      "src",
      `${base}.d.ts`,
    );
    if (!(await fileExists(dtsPath))) {
      missingDeclarations.push(`shared/dist/types/src/${base}.d.ts`);
    }
  }
  if (missingDeclarations.length) {
    throw new Error(
      "Runtime export declaration files missing (Docker clean build will fail with TS7016): " +
        missingDeclarations.join(", ") +
        ". Ensure each shared/src/*.js has a companion .ts file.",
    );
  }

  // NOTE: server/dist scanning for @aivis/shared-types imports was removed.
  // TypeScript (tsc --noEmit) already enforces shared-type contracts at build
  // time. Re-scanning server/dist here is too slow and adds no safety beyond tsc.

  if (missing.length) {
    throw new Error(
      "Shared runtime exports missing: " +
        missing.join(", ") +
        ". Detected exports: " +
        JSON.stringify([...exported].slice(0, 40)),
    );
  }

  log("Shared runtime exports OK —", required.join(", "));
}

async function checkServerBuild() {
  log("Checking server build artifacts...");
  const serverDist = path.join(root, "server", "dist");
  if (!(await exists(serverDist)))
    throw new Error("Missing server/dist directory");

  const serverPkgPath = path.join(root, "server", "package.json");
  let entryCandidates = [
    path.join(serverDist, "server.js"),
    path.join(serverDist, "index.js"),
  ];

  if (await fileExists(serverPkgPath)) {
    try {
      const pkg = JSON.parse(await fs.readFile(serverPkgPath, "utf8"));
      if (pkg.main) entryCandidates.unshift(path.join(serverDist, pkg.main));
      if (pkg.exports) {
        const exportsStr = JSON.stringify(pkg.exports);
        // simple check: if exports mention dist/server or dist/index, add candidates
        if (exportsStr.includes("server.js"))
          entryCandidates.unshift(path.join(serverDist, "server.js"));
      }
    } catch (e) {
      // ignore
    }
  }

  const found = entryCandidates.find((p) => fileExists(p));
  if (!found) {
    // also try any top-level .js file in server/dist
    const files = await fs.readdir(serverDist).catch(() => []);
    const anyJs = files.find((f) => f.endsWith(".js"));
    if (!anyJs) throw new Error("No JS entry found in server/dist");
    log("Found server/dist entry:", anyJs);
  } else {
    log("Found server entry:", await found);
  }
}

async function tryImportModule(candidate) {
  try {
    const url = pathToFileURL(candidate).href;
    return await import(url);
  } catch (e) {
    return null;
  }
}

async function checkScoringContract() {
  // Static artifact inspection — never import server.js or any module that
  // boots DB connections, workers, or HTTP listeners. Dynamic import of the
  // full server causes open-handle hangs in CI / Docker build hooks.
  log("Checking scoring contract (static inspection)...");

  const isolated = [
    path.join(root, "server", "dist", "services", "scoringEngine.js"),
    path.join(root, "server", "dist", "services", "scoringEngine", "index.js"),
    path.join(root, "server", "dist", "scoringEngine.js"),
  ];

  for (const c of isolated) {
    if (await fileExists(c)) {
      const txt = await fs.readFile(c, "utf8").catch(() => "");
      if (txt.includes("computeBlendedAIVisibilityScore")) {
        log("Scoring contract OK (isolated module) —", path.relative(root, c));
        return;
      }
    }
  }

  // Fallback: scan entire server/dist for the symbol — never import anything.
  const serverDist = path.join(root, "server", "dist");
  const SYMBOL = "computeBlendedAIVisibilityScore";
  let foundIn = "";
  const walk = async (d) => {
    const entries = await fs
      .readdir(d, { withFileTypes: true })
      .catch(() => []);
    for (const e of entries) {
      if (foundIn) return; // short-circuit
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        await walk(p);
        continue;
      }
      if (!e.isFile() || (!p.endsWith(".js") && !p.endsWith(".mjs"))) continue;
      const stat = await fs.stat(p).catch(() => null);
      if (stat && stat.size > 2 * 1024 * 1024) continue; // skip mega-bundles
      const txt = await fs.readFile(p, "utf8").catch(() => "");
      if (txt.includes(SYMBOL)) foundIn = path.relative(root, p);
    }
  };
  if (await exists(serverDist)) await walk(serverDist);

  if (!foundIn)
    throw new Error(
      `${SYMBOL} not found in server/dist — scoring module missing from build`,
    );

  log("Scoring contract OK (dist scan) —", foundIn);
}

async function checkX402RouteContract() {
  log("Checking x402 MCP route contract...");

  const routeFile = path.join(
    root,
    "server",
    "src",
    "routes",
    "mcpTools.routes.ts",
  );
  if (!(await fileExists(routeFile))) {
    throw new Error(
      "MCP tools route file missing: server/src/routes/mcpTools.routes.ts",
    );
  }

  const txt = await fs.readFile(routeFile, "utf8");

  if (!txt.includes("buildX402Middleware"))
    throw new Error(
      "x402 payment gate missing from MCP tools route (buildX402Middleware not found)",
    );

  if (!txt.includes("run_audit") && !txt.includes("run_ai_visibility_audit"))
    throw new Error(
      "Protected MCP tool route 'run_audit' not found in mcpTools.routes.ts",
    );

  // Confirm the queue-backed pattern is in place (not inline pipeline)
  if (txt.includes("runAnalysisPipeline"))
    throw new Error(
      "mcpTools.routes.ts still calls runAnalysisPipeline inline — must enqueue job instead (payment protection regression)",
    );

  // Confirm payment is stored in paid_jobs (not ephemeral queue)
  if (!txt.includes("recordPayment"))
    throw new Error(
      "mcpTools.routes.ts must call recordPayment() to persist x402 settlement to paid_jobs ledger",
    );
  if (!txt.includes("createPaidJob"))
    throw new Error(
      "mcpTools.routes.ts must call createPaidJob() to create the paid_jobs bridge row",
    );

  // Confirm free get_audit_result retrieval tool is present and has NO payment gate
  if (!txt.includes("get_audit_result"))
    throw new Error(
      "mcpTools.routes.ts must include free 'get_audit_result' retrieval route",
    );
  // get_audit_result route must not have buildX402Middleware applied to it.
  // Use the LAST occurrence of "get_audit_result" to avoid picking up comment
  // lines at the top of the file that appear before the paid run_audit route.
  const lastGetResultIdx = txt.lastIndexOf("get_audit_result");
  const getResultSection = txt.slice(lastGetResultIdx);
  if (getResultSection.includes("buildX402Middleware"))
    throw new Error(
      "'get_audit_result' route must NOT have x402 payment gate (free retrieval)",
    );

  // Verify toolManifest.json lists get_audit_result as free
  const manifestFile = path.join(
    root,
    "server",
    "src",
    "mcp",
    "toolManifest.json",
  );
  if (await fileExists(manifestFile)) {
    const manifest = await fs.readFile(manifestFile, "utf8");
    if (!manifest.includes("get_audit_result"))
      throw new Error("toolManifest.json must list 'get_audit_result' tool");
    // The manifest entry must include "free" (not a price)
    const manifestObj = JSON.parse(manifest);
    const freeTool = manifestObj?.tools?.find(
      (t) => t.name === "get_audit_result",
    );
    if (!freeTool || freeTool.price !== "free")
      throw new Error(
        "toolManifest.json: 'get_audit_result' price must be 'free'",
      );
  }

  const contract = {
    route: "/api/mcp/tools/run_audit",
    method: "POST",
    payment: "x402",
    tool: "run_ai_visibility_audit",
    execution: "paid_jobs",
    retrieval: {
      route: "/api/mcp/tools/get_audit_result/:jobId",
      payment: "free",
    },
  };
  log("x402 route contract:", JSON.stringify(contract));
  log("x402 route contract OK");
}

async function checkEnvContract() {
  // Allow skipping env checks via CLI flag or env var for local/dev runs
  const skipEnv =
    process.argv.includes("--skip-env") || process.env.SKIP_ENV_CHECK === "1";
  if (skipEnv) {
    log(
      "Skipping environment variable checks due to --skip-env or SKIP_ENV_CHECK",
    );
    return;
  }

  log("Checking required environment variables...");
  const required = [
    "DATABASE_URL",
    "JWT_SECRET",
    "SESSION_SECRET",
    "FRONTEND_URL",
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "REDIS_URL",
  ];
  const missing = [];
  for (const k of required) {
    if (!process.env[k]) missing.push(k);
  }

  const hasAiKey = [
    "OPENROUTER_API_KEY",
    "OPEN_ROUTER_API_KEY",
    "OPENAI_API_KEY",
    "ANTHROPIC_API_KEY",
    "CLAUDE_API_KEY",
    "GOOGLE_API_KEY",
    "GEMINI_API_KEY",
    "OLLAMA_BASE_URL",
  ].some((key) => Boolean(process.env[key]));

  if (!hasAiKey) {
    missing.push(
      "AI provider key (OPENROUTER_API_KEY | OPENAI_API_KEY | ANTHROPIC_API_KEY | GOOGLE_API_KEY | GEMINI_API_KEY | OLLAMA_BASE_URL)",
    );
  }

  if (missing.length === 0) {
    log("Required env vars present in process.env");
    return;
  }

  // fallback: check the reference multiservice toml (not read by Railway) for declared variables
  const railwayPath = path.join(root, "ops/railway/multiservice.reference.toml");
  let railwayRaw = "";
  if (await fileExists(railwayPath))
    railwayRaw = await fs.readFile(railwayPath, "utf8");

  const declared = [];
  if (railwayRaw) {
    for (const m of railwayRaw.matchAll(/([A-Z0-9_]+)\s*=\s*"([^"]*)"/g)) {
      declared.push(m[1]);
    }
  }

  const stillMissing = missing.filter((m) => !declared.includes(m));
  if (stillMissing.length) {
    throw new Error("Missing required env vars: " + stillMissing.join(", "));
  }

  log("Required env vars declared in ops/railway/multiservice.reference.toml");
}

async function checkWorkerRoles() {
  log("Checking worker role contract...");
  const allowed = new Set(["api", "queue", "automation"]);
  const roles = new Set();

  // check process.env
  if (process.env.WORKER_ROLE) roles.add(process.env.WORKER_ROLE);

  // parse the reference multiservice toml for WORKER_ROLE assignments
  const railwayPath = path.join(root, "ops/railway/multiservice.reference.toml");
  if (await fileExists(railwayPath)) {
    const txt = await fs.readFile(railwayPath, "utf8");
    for (const m of txt.matchAll(/WORKER_ROLE\s*=\s*"([^"]+)"/g)) {
      roles.add(m[1]);
    }
  }

  if (roles.size === 0) {
    log("No WORKER_ROLE found in env or the reference multiservice toml — assuming api default");
    return;
  }

  const bad = [...roles].filter((r) => !allowed.has(r));
  if (bad.length)
    throw new Error("Unsupported WORKER_ROLE(s) found: " + bad.join(", "));

  log("Worker roles OK:", [...roles].join(", "));
}

async function checkRouteCollisions() {
  log("Checking route collisions and internal route auth...");
  // Scan source only — server/dist is large and the same checks apply to source.
  const searchDirs = [path.join(root, "server", "src")];
  const files = [];
  for (const dir of searchDirs) {
    try {
      const walk = async (d) => {
        const entries = await fs.readdir(d, { withFileTypes: true });
        for (const e of entries) {
          const p = path.join(d, e.name);
          if (e.isDirectory()) await walk(p);
          else if (e.isFile() && (p.endsWith(".ts") || p.endsWith(".tsx"))) {
            // Skip very large files (generated, bundled)
            const stat = await fs.stat(p).catch(() => null);
            if (stat && stat.size > 1024 * 1024) continue;
            files.push(p);
          }
        }
      };
      await walk(dir);
    } catch (e) {
      // ignore missing dirs
    }
  }

  let foundHealth = false;
  const internalProblems = [];

  for (const f of files) {
    const txt = await fs.readFile(f, "utf8").catch(() => "");
    if (!txt) continue;
    if (txt.includes("/api/health")) foundHealth = true;
    if (txt.includes("/internal/")) {
      // require auth marker in same file
      const hasAuth =
        /authRequired|authMiddleware|ensureAuth|requireAuth|auth\(|authenticate/.test(
          txt,
        );
      if (!hasAuth) internalProblems.push(f);
    }
  }

  if (!foundHealth) throw new Error("Route /api/health not found in source");
  if (internalProblems.length)
    throw new Error(
      "Internal routes without auth middleware found in files:\n" +
        internalProblems.join("\n"),
    );

  log("Route checks OK");
}

async function main() {
  try {
    await checkSharedArtifact();
    await checkSharedExports();
    await checkServerBuild();
    await checkScoringContract();
    await checkEnvContract();
    await checkWorkerRoles();
    await checkRouteCollisions();
    await checkX402RouteContract();
    log("All production contract checks passed");
    process.exit(0);
  } catch (e) {
    console.error("[check-production-contract] FAILED:", e.message || e);
    process.exit(2);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
