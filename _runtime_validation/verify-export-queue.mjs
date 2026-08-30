// Verify the actual byte content of exportQueueWorker.ts at lines 565 and 587
// to determine if the source file is truly fixed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const f = path.join(
  here,
  "..",
  "server",
  "src",
  "workers",
  "exportQueueWorker.ts",
);
const lines = fs.readFileSync(f, "utf8").split(/\r?\n/);
const out = [`Total lines: ${lines.length}`];
for (const n of [
  560, 563, 564, 565, 566, 567, 583, 584, 585, 586, 587, 588, 589, 590, 591,
  592, 593, 594, 595, 596,
]) {
  if (n < lines.length) {
    out.push(`${String(n + 1).padStart(4, " ")}: ${lines[n]}`);
  }
}
fs.writeFileSync(
  path.join(here, "export-queue-line-check.txt"),
  out.join("\n"),
  "utf8",
);
console.log("WROTE export-queue-line-check.txt");
