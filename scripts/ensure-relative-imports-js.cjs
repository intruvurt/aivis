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
const allowedNoChange = new Set([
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

function normalizeSpecifier(spec) {
  // spec is like ./foo or ../bar/baz or ./file.ts
  if (!spec.startsWith("./") && !spec.startsWith("../")) return spec;
  if (spec.endsWith("/")) return spec; // directory import, skip
  const ext = path.extname(spec);
  if (ext) {
    const extLower = ext.toLowerCase();
    if (allowedNoChange.has(extLower)) return spec; // ok
    // convert known code ext to .js
    if (
      extLower === ".ts" ||
      extLower === ".tsx" ||
      extLower === ".jsx" ||
      extLower === ".mts" ||
      extLower === ".cts"
    ) {
      return spec.slice(0, -ext.length) + ".js";
    }
    return spec; // unknown ext, leave
  }
  // no extension -> add .js
  return spec + ".js";
}

async function processFile(filePath) {
  let content = await fs.readFile(filePath, "utf8");
  const original = content;
  const lines = content.split(/\r?\n/);
  let changed = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!/\b(import|from|export|require)\b/.test(line)) continue;
    // Replace all quoted specifiers in the line
    const replaced = line.replace(
      /(['"])(\.\.?\/[^'"\n]+?)\1/g,
      (m, quote, spec) => {
        // ignore protocol-like or data: URIs
        if (/^\.\.?\//.test(spec)) {
          const norm = normalizeSpecifier(spec);
          if (norm !== spec) {
            changed = true;
            return quote + norm + quote;
          }
        }
        return m;
      },
    );
    if (replaced !== line) lines[i] = replaced;
  }

  if (changed) {
    const newContent = lines.join("\n");
    await fs.writeFile(filePath, newContent, "utf8");
    console.log("Patched:", path.relative(root, filePath));
    return true;
  }
  return false;
}

(async function main() {
  try {
    const files = await walk(root);
    console.log("Scanning", files.length, "files");
    let modified = 0;
    for (const f of files) {
      if (f.indexOf(path.sep + "node_modules" + path.sep) !== -1) continue;
      try {
        const ok = await processFile(f);
        if (ok) modified++;
      } catch (e) {
        console.error("Error processing", f, e && e.message);
      }
    }
    console.log("Done. Modified", modified, "files.");
    process.exit(0);
  } catch (err) {
    console.error("Fatal error", err);
    process.exit(2);
  }
})();
