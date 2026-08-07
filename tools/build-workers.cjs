#!/usr/bin/env node
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const workersDir = path.join(repoRoot, "workers");

if (!fs.existsSync(workersDir)) {
  console.log("[build-workers] No workers/ directory found; skipping.");
  process.exit(0);
}

const entries = fs
  .readdirSync(workersDir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name);

if (entries.length === 0) {
  console.log("[build-workers] No worker packages found; skipping.");
  process.exit(0);
}

let failed = false;
for (const name of entries) {
  const pkgPath = path.join(workersDir, name, "package.json");
  if (!fs.existsSync(pkgPath)) {
    console.log(`[build-workers] Skipping ${name} (no package.json)`);
    continue;
  }
  const pkg = require(pkgPath);
  const hasBuild = pkg.scripts && typeof pkg.scripts.build === "string";
  const hasTypecheck = pkg.scripts && typeof pkg.scripts.typecheck === "string";
  if (!hasBuild && !hasTypecheck) {
    console.log(
      `[build-workers] No build/typecheck script for ${name}; skipping.`,
    );
    continue;
  }

  const cmd = hasBuild ? ["run", "build"] : ["run", "typecheck"];

  // Railpack/npm optional dependency installs can skip Rolldown native bindings.
  // Run the browser-worker guard explicitly before build so CI is resilient
  // even if the package script drifts.
 if (hasBuild && name === "browser-worker") {
  const guardScript = path.join(
    workersDir,
    name,
    "scripts",
    "ensure-rolldown-binding.cjs",
  );

  if (fs.existsSync(guardScript)) {
    console.log(
      "[build-workers] Running browser-worker Rolldown binding guard"
    );

    const guardRes = spawnSync(
      process.execPath,
      [guardScript],
      {
        cwd: path.join(workersDir, name),
        stdio: "inherit",
      }
    );

    if (guardRes.error || guardRes.status !== 0) {
      console.error(
        `[build-workers] browser-worker binding guard failed`
      );

      failed = true;
      continue;
    }
  }
    if (fs.existsSync(guardScript)) {
      console.log(
        "[build-workers] Running browser-worker Rolldown binding guard",
      );
      const guardRes = spawnSync("node", [guardScript], {
        cwd: path.join(workersDir, name),
        stdio: "inherit",
        shell: true,
      });
      if (guardRes.error || guardRes.status !== 0) {
        console.error(
          `[build-workers] browser-worker binding guard failed (status=${guardRes.status}).`,
        );
        failed = true;
        continue;
      }
    }
  }

  console.log(`[build-workers] Executing npm ${cmd.join(" ")} in ${name}`);
  // Prefer invoking npm in the worker folder to respect their local devDependencies
  const res = spawnSync("npm", cmd, {
    cwd: path.join(workersDir, name),
    stdio: "inherit",
    shell: true,
  });
  if (res.error || res.status !== 0) {
    console.error(
      `[build-workers] Worker ${name} failed (status=${res.status}).`,
    );
    failed = true;
  }
}

if (failed) process.exit(1);
console.log("[skilled-workers] All workers processed successfully.");
