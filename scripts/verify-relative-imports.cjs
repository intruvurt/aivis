"use strict";
const fs = require("fs").promises;
const path = require("path");

const root = path.resolve(__dirname, "..");
const skipDirs = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "out",
  ".next",
]);
const sourceExts = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];
const skipFileSuffix = ".d.ts";
const allowed = new Set([
  ".js",
  ".mjs",
  ".cjs",
  ".json",
  ".css",
  ".scss",
  ".less",
  ".svg",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".avif",
  ".ico",
  ".map",
]);

function isSourceFile(name) {
  if (name.endsWith(skipFileSuffix)) return false;
  return sourceExts.some((ext) => name.endsWith(ext));
}

async function walk(dir) {
  let results = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const ent of entries) {
    if (skipDirs.has(ent.name)) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      results = results.concat(await walk(full));
    } else if (ent.isFile() && isSourceFile(ent.name)) {
      results.push(full);
    }
  }
  return results;
}

async function analyzeFile(filePath) {
  const content = await fs.readFile(filePath, "utf8");
  const rel = path.relative(root, filePath);
  const matches = [];
  const regex = /(['"])(\.\.?\/[^'"\n]+?)\1/g;
  let m;
  while ((m = regex.exec(content)) !== null) {
    const spec = m[2];
    // ignore if spec already ends with allowed ext
    const ext = path.extname(spec).toLowerCase();
    if (!ext || !allowed.has(ext)) {
      matches.push(spec);
    }
  }
  return matches.length ? { file: rel, matches } : null;
}

(async function main() {
  try {
    const files = await walk(root);
    const results = [];
    for (const f of files) {
      if (f.indexOf(path.sep + "node_modules" + path.sep) !== -1) continue;
      try {
        const r = await analyzeFile(f);
        if (r) results.push(r);
      } catch (e) {
        console.error("Err reading", f, e && e.message);
      }
    }
    if (results.length === 0) {
      console.log(
        "OK: No relative import specifiers lacking allowed extensions found.",
      );
      process.exit(0);
    }
    console.log(
      "Found",
      results.length,
      "files with relative specifiers potentially missing extensions:",
    );
    for (const r of results) {
      console.log("-", r.file);
      for (const s of r.matches.slice(0, 20)) console.log("   ", s);
      if (r.matches.length > 20)
        console.log("    ...", r.matches.length - 20, "more");
    }
    process.exit(0);
  } catch (err) {
    console.error("Fatal", err);
    process.exit(2);
  }
})();
