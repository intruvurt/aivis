#!/usr/bin/env node
import fs from "fs";
import path from "path";

const root = process.cwd();
const serverDist = path.join(root, "server", "dist");

async function main() {
  let shared;
  try {
    shared = await import("@aivis/shared-types");
  } catch (e) {
    console.error(
      "[check-runtime-imports] Failed to import @aivis/shared-types:",
      e && e.message ? e.message : e,
    );
    process.exit(2);
  }

  const sharedKeys = new Set(Object.keys(shared));
  console.log(
    "[check-runtime-imports] shared exports:",
    Array.from(sharedKeys).sort().join(", "),
  );

  // Quick sanity: ensure critical symbol is present
  if (!sharedKeys.has("PRIVATE_EXPOSURE_SCAN_PACKAGING")) {
    console.error(
      "[check-runtime-imports] CRITICAL: PRIVATE_EXPOSURE_SCAN_PACKAGING missing from shared exports",
    );
    process.exit(1);
  }

  if (!fs.existsSync(serverDist)) {
    console.error(
      "[check-runtime-imports] server/dist not found at",
      serverDist,
    );
    process.exit(2);
  }

  const jsFiles = [];
  function walk(dir) {
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) walk(p);
      else if (st.isFile() && p.endsWith(".js")) jsFiles.push(p);
    }
  }
  walk(serverDist);

  const importRegex =
    /import\s*\{([^}]+)\}\s*from\s*['"]@aivis\/shared-types(?:\/[A-Za-z0-9_\-\/]*)?['"]/g;
  const reqDestructRegex =
    /const\s*\{([^}]+)\}\s*=\s*require\(['"]@aivis\/shared-types(?:\/[A-Za-z0-9_\-\/]*)?['"]\)/g;

  const missing = new Map();
  for (const file of jsFiles) {
    const txt = fs.readFileSync(file, "utf8");
    let m;
    importRegex.lastIndex = 0;
    while ((m = importRegex.exec(txt))) {
      const names = m[1]
        .split(",")
        .map((s) => s.split(" as ")[0].trim())
        .filter(Boolean);
      for (const n of names) {
        if (!sharedKeys.has(n)) {
          if (!missing.has(file)) missing.set(file, new Set());
          missing.get(file).add(n);
        }
      }
    }

    reqDestructRegex.lastIndex = 0;
    while ((m = reqDestructRegex.exec(txt))) {
      const names = m[1]
        .split(",")
        .map((s) => s.split(":")[0].trim())
        .filter(Boolean);
      for (const n of names) {
        if (!sharedKeys.has(n)) {
          if (!missing.has(file)) missing.set(file, new Set());
          missing.get(file).add(n);
        }
      }
    }
  }

  if (missing.size) {
    console.error(
      "[check-runtime-imports] Found missing runtime exports used by server/dist:",
    );
    for (const [file, names] of missing) {
      console.error(" ", file, "→", Array.from(names).join(", "));
    }
    process.exit(1);
  }

  console.log(
    "[check-runtime-imports] OK — runtime imports align with @aivis/shared-types exports",
  );
}

main();
