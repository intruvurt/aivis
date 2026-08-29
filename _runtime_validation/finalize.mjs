// DEPLOY-001 final-state aggregator. Reads every relevant artifact and
// writes a single consolidated dump.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

function read(name) {
  try {
    return fs.readFileSync(path.join(here, name), "utf8");
  } catch {
    return `(missing: ${name})`;
  }
}
function tail(name, n = 40) {
  const s = read(name);
  const lines = s.split("\n");
  return lines.slice(-n).join("\n");
}

const out = [
  "=== DEPLOY-001 FINAL STATE DUMP ===",
  "",
  "--- build-status.txt ---",
  read("build-status.txt"),
  "",
  "--- build-status-bin.txt ---",
  read("build-status-bin.txt"),
  "",
  "--- build-output.txt (last 40 lines) ---",
  tail("build-output.txt"),
  "",
  "--- typecheck-result.txt ---",
  read("typecheck-result.txt"),
  "",
  "--- typecheck-status.txt ---",
  read("typecheck-status.txt"),
  "",
  "--- selftest-report.json ---",
  read("selftest-report.json"),
  "",
  "--- validation-summary.json ---",
  read("validation-summary.json"),
  "",
].join("\n");
fs.writeFileSync(path.join(here, "final-state.txt"), out, "utf8");
console.log("WROTE final-state.txt");
