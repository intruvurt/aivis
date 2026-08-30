// Run the diagnostic scripts in sequence and write the combined output to
// a single file. Uses spawn so we never get bitten by shell interpolation
// of the `$e` in the workspace path.
import { spawn } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");
const nodeExe = process.execPath;

function run(name, script) {
  return new Promise((resolve) => {
    const chunks = { stdout: "", stderr: "" };
    const child = spawn(nodeExe, [script], {
      cwd: repoRoot,
      shell: false,
      windowsHide: true,
    });
    child.stdout.on("data", (c) => (chunks.stdout += c.toString()));
    child.stderr.on("data", (c) => (chunks.stderr += c.toString()));
    child.on("error", (e) => (chunks.stderr += "[spawn err] " + e.message));
    child.on("close", (code) => {
      resolve({ name, code, ...chunks });
    });
  });
}

const results = [];
results.push(await run("parse-check", path.join(here, "parse-check.mjs")));
results.push(
  await run("verify-export-queue", path.join(here, "verify-export-queue.mjs")),
);

const out = results
  .map(
    (r) =>
      `=== ${r.name} (exit ${r.code}) ===\n` +
      `--- STDOUT ---\n${r.stdout}\n` +
      `--- STDERR ---\n${r.stderr}\n`,
  )
  .join("\n");
fs.writeFileSync(path.join(here, "diagnostics-combined.log"), out, "utf8");
console.log(out);
