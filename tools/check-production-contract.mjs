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
  log("Checking shared package runtime exports (from built output)...");
  const sharedIndex = path.join(root, "shared", "dist", "index.js");
  if (!(await fileExists(sharedIndex))) {
    throw new Error("Built shared index not found at " + sharedIndex);
  }

  const mod = await tryImportModule(sharedIndex);
  if (!mod)
    throw new Error("Failed to import built shared module at " + sharedIndex);

  const required = [
    "TOOL_CREDIT_COSTS",
    "MILESTONES",
    "uiTierFromCanonical",
    "TIER_LIMITS",
    "CANONICAL_TIERS",
  ];
  const missing = [];
  for (const name of required) {
    if (!(name in mod) && !(mod.default && name in mod.default))
      missing.push(name);
  }

  // Also detect any named imports from @aivis/shared-types inside server/dist
  // so we can catch regressions automatically instead of relying on a
  // manually maintained required list.
  try {
    const serverDist = path.join(root, "server", "dist");
    const serverImports = new Set();
    const walk = async (d) => {
      const entries = await fs.readdir(d, { withFileTypes: true });
      for (const e of entries) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) await walk(p);
        else if (e.isFile() && (p.endsWith('.js') || p.endsWith('.mjs') || p.endsWith('.ts'))) {
          const txt = await fs.readFile(p, 'utf8').catch(() => '');
          if (!txt) continue;
          for (const m of txt.matchAll(/from\s+['"]@aivis\/shared-types['"]/g)) {
            // find the import clause on the same line
            const line = txt.substring(Math.max(0, txt.lastIndexOf('\n', m.index)), txt.indexOf('\n', m.index));
            const clauseMatch = line.match(/import\s+\{([^}]+)\}/);
            if (clauseMatch) {
              const names = clauseMatch[1].split(',').map(s=>s.trim()).filter(Boolean);
              for (const n of names) serverImports.add(n.replace(/\s+as\s+.*$/,'').trim());
            }
          }
        }
      }
    };
    if (await exists(serverDist)) await walk(serverDist);

    if (serverImports.size) {
      for (const name of serverImports) {
        if (!(name in mod) && !(mod.default && name in mod.default)) {
          if (!missing.includes(name)) missing.push(name);
        }
      }
      if (serverImports.size) log('Detected server imports from @aivis/shared-types:', [...serverImports].join(', '));
    }
  } catch (e) {
    // non-fatal: best-effort scanning
    log('Warning: failed to scan server imports for shared-types:', e && e.message ? e.message : e);
  }

  if (missing.length) {
    const available = Object.keys(mod).concat(
      mod.default ? Object.keys(mod.default) : [],
    );
    throw new Error(
      "Shared runtime exports missing: " +
        missing.join(", ") +
        ". Available exports: " +
        JSON.stringify(available),
    );
  }

  log("Shared runtime exports OK", required.join(", "));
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

async function findScorerModule() {
  const candidates = [
    path.join(root, "server", "dist", "services", "scoringEngine.js"),
    path.join(root, "server", "dist", "services", "scoringEngine", "index.js"),
    path.join(root, "server", "dist", "scoringEngine.js"),
    path.join(root, "server", "dist", "index.js"),
    path.join(root, "server", "dist", "server.js"),
  ];

  for (const c of candidates) {
    if (await fileExists(c)) {
      const mod = await tryImportModule(c);
      if (mod) return { mod, path: c };
    }
  }

  // try importing package root
  const packageIndex = path.join(root, "server", "dist", "index.js");
  if (await fileExists(packageIndex)) {
    const mod = await tryImportModule(packageIndex);
    if (mod) return { mod, path: packageIndex };
  }

  return null;
}

async function checkScoringContract() {
  log("Checking scoring contract...");
  const found = await findScorerModule();
  if (!found) throw new Error("Unable to locate scoring module in server/dist");

  const { mod, path: modPath } = found;
  log("Imported scoring module from", modPath);

  // find exported function
  let fn = null;
  if (typeof mod.computeBlendedAIVisibilityScore === "function")
    fn = mod.computeBlendedAIVisibilityScore;
  else if (
    mod.default &&
    typeof mod.default.computeBlendedAIVisibilityScore === "function"
  )
    fn = mod.default.computeBlendedAIVisibilityScore;
  else if (
    typeof mod.default === "function" &&
    /computeBlendedAIVisibilityScore/i.test(mod.default.name)
  )
    fn = mod.default;
  else {
    // search exported keys
    for (const k of Object.keys(mod)) {
      if (
        /computeBlendedAIVisibilityScore/i.test(k) &&
        typeof mod[k] === "function"
      ) {
        fn = mod[k];
        break;
      }
    }
  }

  if (!fn)
    throw new Error(
      "computeBlendedAIVisibilityScore not exported from scoring module",
    );

  // try calling the function with a safe sample input
  let result;
  const attempts = [
    [],
    [{}],
    [{ on_page_score: 0.2, external_score: 0.8 }],
    [0.2, 0.8],
  ];
  let lastErr = null;
  for (const args of attempts) {
    try {
      const r = fn(...args);
      result = await Promise.resolve(r);
      break;
    } catch (e) {
      lastErr = e;
    }
  }

  if (typeof result !== "object" || result === null) {
    throw new Error("Scoring function did not return an object");
  }

  const ok =
    typeof result.blended_score === "number" &&
    typeof result.on_page_score === "number" &&
    typeof result.blend_applied === "boolean";
  if (!ok) {
    log("Scoring result shape:", result);
    throw new Error(
      "Scoring result shape mismatch: expected { blended_score:number, on_page_score:number, blend_applied:boolean }",
    );
  }

  log("Scoring contract OK");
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
    "REDIS_URL",
    "JWT_SECRET",
    "STRIPE_SECRET_KEY",
  ];
  const missing = [];
  for (const k of required) {
    if (!process.env[k]) missing.push(k);
  }

  if (missing.length === 0) {
    log("Required env vars present in process.env");
    return;
  }

  // fallback: check railway.toml for declared variables
  const railwayPath = path.join(root, "railway.toml");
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

  log("Required env vars declared in railway.toml");
}

async function checkWorkerRoles() {
  log("Checking worker role contract...");
  const allowed = new Set(["api", "queue", "automation"]);
  const roles = new Set();

  // check process.env
  if (process.env.WORKER_ROLE) roles.add(process.env.WORKER_ROLE);

  // parse railway.toml for WORKER_ROLE assignments
  const railwayPath = path.join(root, "railway.toml");
  if (await fileExists(railwayPath)) {
    const txt = await fs.readFile(railwayPath, "utf8");
    for (const m of txt.matchAll(/WORKER_ROLE\s*=\s*"([^"]+)"/g)) {
      roles.add(m[1]);
    }
  }

  if (roles.size === 0) {
    log("No WORKER_ROLE found in env or railway.toml — assuming api default");
    return;
  }

  const bad = [...roles].filter((r) => !allowed.has(r));
  if (bad.length)
    throw new Error("Unsupported WORKER_ROLE(s) found: " + bad.join(", "));

  log("Worker roles OK:", [...roles].join(", "));
}

async function checkRouteCollisions() {
  log("Checking route collisions and internal route auth...");
  const searchDirs = [
    path.join(root, "server", "src"),
    path.join(root, "server", "dist"),
  ];
  const files = [];
  for (const dir of searchDirs) {
    try {
      const walk = async (d) => {
        const entries = await fs.readdir(d, { withFileTypes: true });
        for (const e of entries) {
          const p = path.join(d, e.name);
          if (e.isDirectory()) await walk(p);
          else if (
            e.isFile() &&
            (p.endsWith(".js") ||
              p.endsWith(".ts") ||
              p.endsWith(".mjs") ||
              p.endsWith(".tsx") ||
              p.endsWith(".jsx"))
          )
            files.push(p);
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
    log("All production contract checks passed");
    process.exit(0);
  } catch (e) {
    console.error("[check-production-contract] FAILED:", e.message || e);
    process.exit(2);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
