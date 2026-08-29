// Filter tsc-trace-stdout.txt for @aivis/shared-types resolution info.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "tsc-trace-stdout.txt");
const dst = path.join(here, "tsc-trace-filtered.txt");

const content = fs.readFileSync(src, "utf8");
const lines = content.split("\n");
const out = [];
for (let i = 0; i < lines.length; i++) {
  const l = lines[i];
  if (
    l.includes("@aivis/shared-types") ||
    l.includes("canonicalEntity") ||
    l.includes("canonicalIntent") ||
    l.includes("Resolving") ||
    l.includes("======") ||
    l.includes("Module name")
  ) {
    // include a couple of context lines
    for (
      let k = Math.max(0, i - 1);
      k <= Math.min(lines.length - 1, i + 2);
      k++
    ) {
      out.push(`${String(k).padStart(6, " ")}: ${lines[k]}`);
    }
    out.push("");
  }
}
fs.writeFileSync(dst, out.join("\n"), "utf8");
console.log("DONE", dst, "matched_lines:", out.length);
