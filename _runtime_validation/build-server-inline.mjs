// Self-contained build driver. Replicates what `npm run build:server` does
// without relying on a shell. This way we always have stdout/stderr captured
// even if the PowerShell session breaks on `$e`.
import { execFileSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");
const serverDir = path.join(repoRoot, "server");
const log = [];
function log1(...args) {
  const s = args.map(String).join(" ");
  process.stdout.write(s + "\n");
  log.push(s);
}
try {
  // 1. rimraf dist
  log1("> rimraf dist");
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

  // 2. tsc -p tsconfig.build.json
  log1("> tsc -p tsconfig.build.json");
  const tsc = path.join(repoRoot, "node_modules", "typescript", "bin", "tsc");
  execFileSync(
    process.execPath,
    [tsc, "-p", path.join(serverDir, "tsconfig.build.json")],
    { cwd: serverDir, stdio: "inherit" },
  );

  // 3. tsc-alias -p tsconfig.build.json
  log1("> tsc-alias -p tsconfig.build.json");
  const tscAlias = path.join(
    repoRoot,
    "node_modules",
    "tsc-alias",
    "dist",
    "index.js",
  );
  if (!fs.existsSync(tscAlias)) {
    throw new Error("tsc-alias not found at " + tscAlias);
  }
  execFileSync(
    process.execPath,
    [tscAlias, "-p", path.join(serverDir, "tsconfig.build.json")],
    { cwd: serverDir, stdio: "inherit" },
  );

  log1("BUILD_OK");
  fs.writeFileSync(path.join(here, "build-status.txt"), "BUILD_OK\n", "utf8");
  fs.writeFileSync(
    path.join(here, "build-output.txt"),
    log.join("\n") + "\n",
    "utf8",
  );
  process.exit(0);
} catch (e) {
  log1("BUILD_FAILED:", e?.message || String(e));
  fs.writeFileSync(
    path.join(here, "build-status.txt"),
    "BUILD_FAILED\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(here, "build-output.txt"),
    log.join("\n") + "\n",
    "utf8",
  );
  process.exit(1);
}
