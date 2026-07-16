#!/usr/bin/env node
import fs from "fs";
import path from "path";
import { pathToFileURL, fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");

function readFileIfExists(p) {
  try {
    return fs.readFileSync(p, "utf8");
  } catch (e) {
    return null;
  }
}

// Recursively resolve and collect declared value exports from .d.ts files.
function collectDeclaredExports(entryDtsPath) {
  const seen = new Set();
  const queue = [entryDtsPath];
  const decls = new Set();

  while (queue.length) {
    const p = queue.shift();
    if (!p || seen.has(p)) continue;
    seen.add(p);
    const txt = readFileIfExists(p);
    if (!txt) continue;

    // collect value declarations
    const constRe = /export\s+(declare\s+)?const\s+([A-Za-z0-9_]+)/g;
    const funcRe = /export\s+(declare\s+)?function\s+([A-Za-z0-9_]+)/g;
    const classRe = /export\s+(declare\s+)?class\s+([A-Za-z0-9_]+)/g;
    const enumRe = /export\s+(declare\s+)?enum\s+([A-Za-z0-9_]+)/g;
    const varRe = /export\s+(declare\s+)?var\s+([A-Za-z0-9_]+)/g;

    let m;
    while ((m = constRe.exec(txt))) decls.add(m[2]);
    while ((m = funcRe.exec(txt))) decls.add(m[2]);
    while ((m = classRe.exec(txt))) decls.add(m[2]);
    while ((m = enumRe.exec(txt))) decls.add(m[2]);
    while ((m = varRe.exec(txt))) decls.add(m[2]);

    // export { A, B } from './foo'; or export { A, B };
    const namedRe = /export\s+\{([\s\S]*?)\}\s*(?:from\s+['"]([^'"\n]+)['"])?/g;
    while ((m = namedRe.exec(txt))) {
      const names = m[1]
        .split(",")
        .map((s) => s.split(" as ")[0].trim())
        .filter(Boolean);
      for (const n of names) {
        // if this is a re-export from another file, follow it
        const from = m[2];
        if (from) {
          // resolve relative path to .d.ts
          let target = from;
          if (!target.endsWith(".d.ts")) {
            target = target.replace(/\.js$/, ".d.ts");
            if (!target.endsWith(".d.ts")) target = target + ".d.ts";
          }
          const candidate = path.resolve(path.dirname(p), target);
          if (fs.existsSync(candidate)) queue.push(candidate);
        } else {
          decls.add(n);
        }
      }
    }

    // export * from './foo'
    const starRe = /export\s+\*\s+from\s+['"]([^'"\n]+)['"]/g;
    while ((m = starRe.exec(txt))) {
      let from = m[1];
      let target = from;
      if (!target.endsWith(".d.ts")) {
        target = target.replace(/\.js$/, ".d.ts");
        if (!target.endsWith(".d.ts")) target = target + ".d.ts";
      }
      const candidate = path.resolve(path.dirname(p), target);
      if (fs.existsSync(candidate)) queue.push(candidate);
    }
  }

  return decls;
}

async function main() {
  // locate entry declaration file
  const candidates = [
    path.join(root, "shared", "dist", "index.d.ts"),
    path.join(root, "shared", "dist", "types", "index.d.ts"),
  ];
  let entry = null;
  for (const c of candidates)
    if (fs.existsSync(c)) {
      entry = c;
      break;
    }
  if (!entry) {
    console.error(
      "[check-shared-declaration-vs-runtime] could not find entry .d.ts in shared/dist",
    );
    process.exit(2);
  }

  const declNames = collectDeclaredExports(entry);

  // load runtime root
  const idx = path.join(root, "shared", "dist", "index.js");
  let runtime;
  try {
    runtime = await import(pathToFileURL(idx).href);
  } catch (err) {
    console.error(
      "[check-shared-declaration-vs-runtime] could not import runtime index.js",
      err.message,
    );
    process.exit(2);
  }
  const rtKeys = new Set(Object.keys(runtime));

  const missing = [];
  for (const name of Array.from(declNames).sort()) {
    if (!rtKeys.has(name)) missing.push(name);
  }

  if (missing.length) {
    console.error(
      "[check-shared-declaration-vs-runtime] MISSING runtime exports (declared in types/index.ts but absent at runtime):",
    );
    missing.forEach((m) => console.error("  •", m));
    process.exit(1);
  }

  console.log(
    "[check-shared-declaration-vs-runtime] OK — all declared names present at runtime",
  );
}

main();
