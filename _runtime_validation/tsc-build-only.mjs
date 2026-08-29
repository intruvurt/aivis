// DEPLOY-001 - server tsc build only, with output capture.
// Some shell + Windows combinations lose tsc's diagnostic stream when
// redirected through `& { ... }` blocks. This driver writes the tsc
// output to a file directly.
import { execFileSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");
const serverDir = path.join(repoRoot, "server");
const tsc = path.join(repoRoot, "node_modules", "typescript", "bin", "tsc");
const out = path.join(here, "tsc-build-output.txt");
const status = path.join(here, "tsc-build-status.txt");

try {
  // rimraf
  const rimraf = path.join(
    serverDir,
    "node_modules",
    "rimraf",
    "dist",
    "cjs",
    "index.js",
  );
  if (fs.existsSync(rimraf)) {
    execFileSync(process.execPath, [rimraf, "dist"], { cwd: serverDir });
  } else {
    fs.rmSync(path.join(serverDir, "dist"), { recursive: true, force: true });
  }

  // tsc -p tsconfig.build.json
  const stdout = execFileSync(
    process.execPath,
    [tsc, "-p", path.join(serverDir, "tsconfig.build.json")],
    { cwd: serverDir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  fs.writeFileSync(out, "TYPECHECK_OK\n" + stdout, "utf8");
  fs.writeFileSync(status, "OK\n", "utf8");
  console.log("TYPECHECK_OK");
  process.exit(0);
} catch (e) {
  const stdout = e?.stdout || "";
  const stderr = e?.stderr || "";
  fs.writeFileSync(
    out,
    "TYPECHECK_FAILED exit=" +
      (e?.status ?? 1) +
      "\n--- STDOUT ---\n" +
      stdout +
      "\n--- STDERR ---\n" +
      stderr +
      "\n",
    "utf8",
  );
  fs.writeFileSync(status, "FAILED exit=" + (e?.status ?? 1) + "\n", "utf8");
  console.log("TYPECHECK_FAILED exit=" + (e?.status ?? 1));
  process.exit(1);
}
