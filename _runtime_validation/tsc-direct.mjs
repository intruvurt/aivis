// Run tsc and write BOTH the captured output AND the result. Always exits
// with a non-zero code on failure so the cmd wrapper can react.
import { spawn } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const tsc = path.join(root, "node_modules", "typescript", "bin", "tsc");
const tsconfig = path.join(root, "server", "tsconfig.json");

const chunks = { stdout: "", stderr: "" };
const child = spawn(process.execPath, [tsc, "--noEmit", "-p", tsconfig], {
  shell: false,
  windowsHide: true,
});
child.stdout.on("data", (c) => (chunks.stdout += c.toString()));
child.stderr.on("data", (c) => (chunks.stderr += c.toString()));
child.on(
  "error",
  (e) => (chunks.stderr += "[spawn error] " + e.message + "\n"),
);
child.on("close", (code) => {
  const out = [
    `=== tsc --noEmit -p server/tsconfig.json (exit ${code}) ===`,
    "--- STDOUT ---",
    chunks.stdout,
    "--- STDERR ---",
    chunks.stderr,
  ].join("\n");
  fs.writeFileSync(path.join(here, "tsc-direct-output.txt"), out, "utf8");
  fs.writeFileSync(
    path.join(here, "tsc-direct-status.txt"),
    String(code ?? 1) + "\n",
    "utf8",
  );
  process.exit(code ?? 1);
});
