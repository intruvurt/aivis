#!/usr/bin/env node
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

async function main() {
  const repoRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
  );
  const pkgPath = path.join(repoRoot, "package.json");
  let pkg;
  try {
    pkg = JSON.parse(await readFile(pkgPath, "utf8"));
  } catch (err) {
    console.error("Failed to read package.json:", err.message || err);
    process.exit(2);
  }

  const scripts = pkg.scripts || {};
  const workflowDir = path.join(repoRoot, ".github", "workflows");
  let files = [];
  try {
    files = await readdir(workflowDir);
  } catch (err) {
    console.error(
      "No workflow directory found at .github/workflows — nothing to validate.",
    );
    process.exit(0);
  }

  const npmRunRegex = /npm(?:\.cmd)?\s+run\s+([a-zA-Z0-9:_-]+)/g;
  const referenced = new Set();

  for (const f of files) {
    if (!f.endsWith(".yml") && !f.endsWith(".yaml")) continue;
    const p = path.join(workflowDir, f);
    const content = await readFile(p, "utf8");
    let m;
    while ((m = npmRunRegex.exec(content)) !== null) {
      referenced.add(m[1]);
    }
  }

  const missing = [];
  for (const name of referenced) {
    if (!Object.prototype.hasOwnProperty.call(scripts, name))
      missing.push(name);
  }

  if (missing.length) {
    console.error(
      "CI contract validation FAILED. The following npm scripts are referenced by workflows but missing from package.json:",
    );
    for (const m of missing) console.error("  -", m);
    process.exit(3);
  }

  console.log(
    "CI contract valid — all referenced npm scripts exist in package.json",
  );
  process.exit(0);
}

main().catch((err) => {
  console.error("Unexpected error:", err && err.stack ? err.stack : err);
  process.exit(4);
});
