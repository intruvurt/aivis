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
    if (allowedNoChange.has(ext.toLowerCase())) return p;
    if (
      ext === ".ts" ||
      ext === ".tsx" ||
      ext === ".jsx" ||
      ext === ".mts" ||
      ext === ".cts"
    ) {
      return p.slice(0, -ext.length) + ".js";
    }
    return p;
  }
  return p + ".js";
}

async function processFile(filePath) {
  let content = await fs.readFile(filePath, "utf8");
  let original = content;

  // Match import/export from '...'; dynamic import('...'); require('...') - but only alter relative paths
  const importExportRegex =
    /(import\s+[\s\S]*?\s+from\s+|export\s+\*\s+from\s+)(['"])(\.{1,2}\/[^'"\n]+)(['"])/g;
  const dynamicImportRegex = /import\(\s*(['"])(\.{1,2}\/[^'"\n]+)\1\s*\)/g;
  const requireRegex = /(require\(\s*(['"])(\.{1,2}\/[^'"\n]+)\2\s*\))/g;

  content = content.replace(
    importExportRegex,
    (match, pre, quote, modulePath, quote2) => {
      const newPath = transformModulePath(modulePath);
      if (newPath === modulePath) return match;
      return pre + quote + newPath + quote2;
    },
  );

  content = content.replace(dynamicImportRegex, (match, quote, modulePath) => {
    const newPath = transformModulePath(modulePath);
    if (newPath === modulePath) return match;
    return `import(${quote}${newPath}${quote})`;
  });

  content = content.replace(requireRegex, (match, whole, quote, modulePath) => {
    const newPath = transformModulePath(modulePath);
    if (newPath === modulePath) return match;
    return `require(${quote}${newPath}${quote})`;
  });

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
      if (f.includes(path.sep + "node_modules" + path.sep)) continue;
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
