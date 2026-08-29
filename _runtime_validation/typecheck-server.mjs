import { execSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const tsc = path.join(root, "node_modules", "typescript", "bin", "tsc");
const tsconfig = path.join(root, "server", "tsconfig.json");
const outFile = path.join(here, "typecheck-result.txt");
const statusFile = path.join(here, "typecheck-status.txt");

let result;
try {
  const out = execSync(
    `"${process.execPath}" "${tsc}" --noEmit -p "${tsconfig}"`,
    {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  result = "TYPECHECK_OK\n" + out;
  fs.writeFileSync(statusFile, "1\n", "utf8");
} catch (e) {
  result =
    "TYPECHECK_FAILED\nstdout:\n" +
    (e.stdout || "") +
    "\nstderr:\n" +
    (e.stderr || "");
  fs.writeFileSync(statusFile, "0\n", "utf8");
}
fs.writeFileSync(outFile, result);
console.log(
  result.startsWith("TYPECHECK_OK") ? "TYPECHECK_OK" : "TYPECHECK_FAILED",
);
