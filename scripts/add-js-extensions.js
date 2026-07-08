#!/usr/bin/env node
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
const fileExtensions = [".ts", ".tsx", ".js", ".jsx"];
const skipFileSuffix = ".d.ts";

function isSourceFile(name) {
  if (name.endsWith(skipFileSuffix)) return false;
  return fileExtensions.some((ext) => name.endsWith(ext));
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

function transformModulePath(p) {
  // only handle relative paths
  if (!p.startsWith("./") && !p.startsWith("../")) return p;
  if (p.endsWith("/")) return p; // skip dir trailing slash
  const ext = path.extname(p);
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
  if (ext) {
    if (allowedNoChange.has(ext.toLowerCase())) return p; // already fine
    // if it's .ts/.tsx/.jsx/.js etc, normalize to .js
    if (
      ext === ".ts" ||
      ext === ".tsx" ||
      ext === ".jsx" ||
      ext === ".mts" ||
      ext === ".cts"
    ) {
      return p.slice(0, -ext.length) + ".js";
    }
    // otherwise keep
    return p;
  }
  // no extension -> append .js
  return p + ".js";
}

async function processFile(filePath) {
  let content = await fs.readFile(filePath, "utf8");
  let original = content;

  // Patterns to match: import ... from '...'; export * from '...'; import('...') dynamic
  const patterns = [
    /(^|\n)(\s*)(import\s+[\s\S]*?\s+from\s+)(['"])(\.{1,2}\/[^'"\n]+)(['"])/gm,
    /(^|\n)(\s*)(export\s+\*\s+from\s+)(['"])(\.{1,2}\/[^'"\n]+)(['"])/gm,
    /(import\(\s*)(['"])(\.{1,2}\/[^'"\n]+)(['"])\s*\)/gm,
  ];

  for (const pat of patterns) {
    content = content.replace(
      pat,
      (match, g1, g2, g3, q1, modulePath, q2, g7) => {
        // For dynamic import pattern the groups differ; handle by checking types
        if (modulePath === undefined) {
          // dynamic import: groups: match, p1, quote, path, quote
          // Need to inspect arguments
          const m = match.match(/(['"])(\.{1,2}\/[^'"\n]+)\1/);
          if (!m) return match;
          const orig = m[0];
          const p = m[2];
          const np = transformModulePath(p);
          if (np === p) return match;
          return match.replace(orig, '"' + np + '"');
        }
        const newPath = transformModulePath(modulePath);
        if (newPath === modulePath) return match;
        // Replace the module path within the matched string
        return match.replace(modulePath, newPath);
      },
    );
  }

  if (content !== original) {
    await fs.writeFile(filePath, content, "utf8");
    console.log("Patched:", path.relative(root, filePath));
    return true;
  }
  return false;
}

(async function main() {
  try {
    const start = Date.now();
    const files = await walk(root);
    console.log("Scanning", files.length, "source files...");
    let changed = 0;
    for (const f of files) {
      // skip files in node_modules path (just in case)
      if (f.includes("node_modules")) continue;
      const ok = await processFile(f);
      if (ok) changed++;
    }
    console.log(
      `Done. Modified ${changed} files in ${(Date.now() - start) / 1000}s`,
    );
    process.exit(0);
  } catch (err) {
    console.error("Error:", err);
    process.exit(2);
  }
})();
