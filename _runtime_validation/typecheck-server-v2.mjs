// Robust typecheck driver that always writes output, even if tsc emits to stderr only.
import { spawnSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const tsc = path.join(root, "node_modules", "typescript", "bin", "tsc");
const tsconfig = path.join(root, "server", "tsconfig.json");
const outFile = path.join(here, "typecheck-result.txt");
const statusFile = path.join(here, "typecheck-status.txt");

const res = spawnSync(process.execPath, [tsc, "--noEmit", "-p", tsconfig], {
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
  shell: false,
});

const stdout = res.stdout || "";
const stderr = res.stderr || "";
const exitCode = res.status ?? 1;

const out = [
  `exit=${exitCode} signal=${res.signal ?? ""}`,
  "--- STDOUT ---",
  stdout,
  "--- STDERR ---",
  stderr,
].join("\n");
fs.writeFileSync(outFile, out, "utf8");
fs.writeFileSync(statusFile, exitCode === 0 ? "1\n" : "0\n", "utf8");
console.log(
  exitCode === 0 ? "TYPECHECK_OK" : `TYPECHECK_FAILED exit=${exitCode}`,
);
process.exit(exitCode);
