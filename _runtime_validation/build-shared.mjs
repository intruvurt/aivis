// Build the shared-types package first, then build the server. The server
// build imports `@aivis/shared-types` from its dist output, so a stale or
// missing dist will cause TS2305 missing-export errors.
import { execFileSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");
const sharedDir = path.join(repoRoot, "shared");
const serverDir = path.join(repoRoot, "server");

const log = [];
function step(msg) {
  process.stdout.write(msg + "\n");
  log.push(msg);
}
function fail(msg) {
  step("FAIL: " + msg);
  fs.writeFileSync(
    path.join(here, "build-output.txt"),
    log.join("\n") + "\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(here, "build-status.txt"),
    "BUILD_FAILED\n",
    "utf8",
  );
  fs.writeFileSync(path.join(here, "build-status-bin.txt"), "0\n", "utf8");
  process.exit(1);
}

try {
  step("=== shared build ===");
  execFileSync(
    process.execPath,
    [path.join(sharedDir, "scripts", "build.cjs")],
    { cwd: sharedDir, stdio: "inherit" },
  );
  step("=== server typecheck ===");
  const tsc = path.join(repoRoot, "node_modules", "typescript", "bin", "tsc");
  execFileSync(
    process.execPath,
    [tsc, "-p", path.join(serverDir, "tsconfig.json"), "--noEmit"],
    { cwd: serverDir, stdio: "inherit" },
  );
  step("=== server build: rimraf dist ===");
  const rimraf = path.join(
    serverDir,
    "node_modules",
    "rimraf",
    "dist",
    "cjs",
    "index.js",
  );
  if (fs.existsSync(rimraf)) {
    execFileSync(process.execPath, [rimraf, "dist"], {
      cwd: serverDir,
      stdio: "inherit",
    });
  } else {
    fs.rmSync(path.join(serverDir, "dist"), { recursive: true, force: true });
  }
  step("=== server build: tsc -p tsconfig.build.json ===");
  execFileSync(
    process.execPath,
    [tsc, "-p", path.join(serverDir, "tsconfig.build.json")],
    { cwd: serverDir, stdio: "inherit" },
  );
  step("=== server build: tsc-alias ===");
  const tscAlias = path.join(
    repoRoot,
    "node_modules",
    "tsc-alias",
    "dist",
    "index.js",
  );
  if (!fs.existsSync(tscAlias)) {
    fail("tsc-alias not found at " + tscAlias);
  }
  execFileSync(
    process.execPath,
    [tscAlias, "-p", path.join(serverDir, "tsconfig.build.json")],
    { cwd: serverDir, stdio: "inherit" },
  );
  step("BUILD_OK");
  fs.writeFileSync(
    path.join(here, "build-output.txt"),
    log.join("\n") + "\n",
    "utf8",
  );
  fs.writeFileSync(path.join(here, "build-status.txt"), "BUILD_OK\n", "utf8");
  fs.writeFileSync(path.join(here, "build-status-bin.txt"), "1\n", "utf8");
  process.exit(0);
} catch (e) {
  fail(e?.message || String(e));
}
