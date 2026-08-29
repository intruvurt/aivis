// Dumps dist files to a single output for inspection.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");
const dist = path.join(repoRoot, "shared", "dist");
const out = path.join(here, "shared-check.txt");

const files = [
  "index.d.ts",
  "canonicalEntity.d.ts",
  "canonicalEntity.js",
  "canonicalIntent.d.ts",
  "canonicalIntent.js",
  "types/index.d.ts",
];
const lines = [];
for (const f of files) {
  const p = path.join(dist, f);
  lines.push(`=== ${f} ===`);
  if (!fs.existsSync(p)) {
    lines.push(`(missing)`);
  } else {
    const content = fs.readFileSync(p, "utf8");
    lines.push(content);
  }
  lines.push("");
}
fs.writeFileSync(out, lines.join("\n"), "utf8");
console.log("DONE", out);
