// Dump specific lines of a file with line numbers and a pipe marker.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const target = path.join(root, "server", "src", "workers", "exportQueueWorker.ts");
const start = Number(process.argv[2] || "550");
const end = Number(process.argv[3] || "600");

const lines = fs.readFileSync(target, "utf8").split(/\r?\n/);
const out = [];
for (let i = start; i < Math.min(end + 1, lines.length); i++) {
  out.push(`${String(i + 1).padStart(4, " ")} | ${lines[i]}`);
}
process.stdout.write(out.join("\n") + "\n");
