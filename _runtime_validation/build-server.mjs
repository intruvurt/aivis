// DEPLOY-001 server build driver. Runs the server build and writes a
// machine-readable status file. Uses process.cwd()/import.meta.url to avoid
// any dependency on shell quoting of paths containing `$e`.
import { spawnSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");
const serverDir = path.join(repoRoot, "server");
if (!fs.existsSync(path.join(serverDir, "package.json"))) {
  console.error("server/package.json not found at", serverDir);
  process.exit(2);
}

const out = spawnSync("cmd.exe", ["/c", "npm.cmd run build"], {
  cwd: serverDir,
  stdio: "pipe",
  shell: false,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});

const stdout = out.stdout ?? "";
const stderr = out.stderr ?? "";
const exitCode = out.status ?? 1;
const log =
  `=== BUILD EXIT ${exitCode} ===\n` +
  `--- STDOUT (${stdout.length} bytes) ---\n` +
  stdout +
  `\n--- STDERR (${stderr.length} bytes) ---\n` +
  stderr +
  "\n";

fs.writeFileSync(path.join(here, "build-output.txt"), log, "utf8");
fs.writeFileSync(
  path.join(here, "build-status.txt"),
  exitCode === 0 ? "BUILD_OK\n" : `BUILD_FAILED exit=${exitCode}\n`,
  "utf8",
);
fs.writeFileSync(
  path.join(here, "build-status-bin.txt"),
  exitCode === 0 ? "1\n" : "0\n",
  "utf8",
);

console.log(exitCode === 0 ? "BUILD_OK" : `BUILD_FAILED exit=${exitCode}`);
process.exit(exitCode);
