// Quick parse-test of exportQueueWorker.ts to confirm no syntax errors.
// We use Node's TypeScript-less approach by reading the file and checking
// brace balance, plus a simple Babel-less parse: try tsc on the file.
import { execFileSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");
const tsc = path.join(repoRoot, "node_modules", "typescript", "bin", "tsc");
const target = path.join(
  repoRoot,
  "server",
  "src",
  "workers",
  "exportQueueWorker.ts",
);

// Quick brace balance check
const src = fs.readFileSync(target, "utf8");
const open = (src.match(/\{/g) || []).length;
const close = (src.match(/\}/g) || []).length;
const parenOpen = (src.match(/\(/g) || []).length;
const parenClose = (src.match(/\)/g) || []).length;

// Run tsc --noEmit just on the file (using --noResolve so we don't check imports)
let tscError = null;
try {
  execFileSync(
    process.execPath,
    [
      tsc,
      "--noEmit",
      "--noResolve",
      "--target",
      "ES2022",
      "--module",
      "NodeNext",
      "--moduleResolution",
      "NodeNext",
      "--strict",
      target,
    ],
    { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
  );
} catch (e) {
  tscError = (e.stdout || "") + (e.stderr || "");
}

const out = [
  `File: ${target}`,
  `Size: ${src.length} bytes`,
  `Brace balance: open=${open} close=${close} diff=${open - close}`,
  `Paren balance: open=${parenOpen} close=${parenClose} diff=${parenOpen - parenClose}`,
  `tsc --noResolve output: ${tscError ? tscError : "(clean)"}`,
].join("\n");
fs.writeFileSync(path.join(here, "parse-check-output.txt"), out, "utf8");
console.log("WROTE parse-check-output.txt");
console.log(out);
