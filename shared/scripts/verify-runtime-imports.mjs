#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const distRoot = path.resolve(scriptDir, "..", "dist");

function listFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listFiles(full));
      continue;
    }
    out.push(full);
  }
  return out;
}

if (!fs.existsSync(distRoot)) {
  console.error(
    `[shared] Runtime import verification failed: dist directory missing at ${distRoot}`,
  );
  process.exit(1);
}

const jsFiles = listFiles(distRoot)
  .filter((file) => file.endsWith(".js"))
  .sort((a, b) => a.localeCompare(b));

for (const file of jsFiles) {
  try {
    await import(pathToFileURL(file).href);
  } catch (err) {
    console.error(`\n[shared] Runtime import verification failed in: ${file}`);
    console.error(err && err.stack ? err.stack : String(err));
    process.exit(1);
  }
}

console.log("[shared] Runtime import resolver verification passed");
