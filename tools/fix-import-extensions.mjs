#!/usr/bin/env node
import fs from "fs";
import path from "path";

const { promises: fsp } = fs;

const targets = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ["client/src", "shared/src"];
const ALLOWED_FILE_EXTS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".mts",
  ".cts",
]);
const EXISTING_EXTS_CHECK = [
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".jsx",
  ".mts",
  ".cts",
  ".json",
];

function isAllowedFile(file) {
  return ALLOWED_FILE_EXTS.has(path.extname(file));
}

async function walk(dir) {
  const out = [];
  try {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === "node_modules" || e.name === "dist" || e.name === ".git")
          continue;
        out.push(...(await walk(full)));
      } else if (e.isFile() && isAllowedFile(full)) {
        out.push(full);
      }
    }
  } catch (err) {
    // ignore missing directories
  }
  return out;
}

function hasExt(spec) {
  // quick check for an extension or query/hash
  if (/\?|#/.test(spec)) return true;
  return /\.[a-z0-9]+$/i.test(spec);
}

function existsSync(p) {
  try {
    return fs.existsSync(p);
  } catch (e) {
    return false;
  }
}

function resolveCandidate(dir, spec) {
  const abs = path.resolve(dir, spec);
  try {
    const st = fs.statSync(abs);
    if (st.isDirectory()) return { type: "directory", abs };
  } catch (e) {
    // not a plain file/dir
  }
  for (const ext of EXISTING_EXTS_CHECK) {
    if (existsSync(abs + ext)) return { type: "file", abs: abs + ext };
  }
  return null;
}

function chooseReplacement(spec, dir) {
  // spec: original import specifier (relative path)
  // dir: directory of importing file
  if (!spec.startsWith(".")) return null;
  if (hasExt(spec)) return null;

  const candidate = resolveCandidate(dir, spec);
  if (candidate && candidate.type === "directory") {
    // prefer index.js inside directory
    return spec.replace(/\/$/, "") + "/index.js";
  }

  // if a file exists with some ext, pick .js as runtime target
  if (candidate && candidate.type === "file") {
    // if the resolved file already has .js-like ext, still normalize to .js in source
    return spec + ".js";
  }

  // fallback: assume file.js
  return spec + ".js";
}

async function processFile(file) {
  const src = await fsp.readFile(file, "utf8");
  let out = src;
  let changed = false;

  // Patterns: import ... from '...'; import '...'; export ... from '...'; dynamic import('...')
  const importFromRE =
    /(^\s*(?:import(?:\s+type)?[\s\S]*?\sfrom\s*))['"]([^'"]+)['"]/gm;
  const importSideRE = /(^\s*import\s*)['"]([^'"]+)['"]/gm;
  const exportFromRE =
    /(^\s*(?:export(?:\s+type)?[\s\S]*?\sfrom\s*))['"]([^'"]+)['"]/gm;
  const dynamicRE = /(import\(\s*)['"]([^'"]+)['"](\s*\))/gm;

  function replaceWith(match, p1, spec) {
    try {
      if (!spec.startsWith(".")) return match;
      if (hasExt(spec)) return match;
      const dir = path.dirname(file);
      const replacement = chooseReplacement(spec, dir);
      if (!replacement) return match;
      changed = true;
      return p1 + `'${replacement}'`;
    } catch (e) {
      return match;
    }
  }

  out = out.replace(importFromRE, replaceWith);
  out = out.replace(importSideRE, replaceWith);
  out = out.replace(exportFromRE, replaceWith);
  out = out.replace(dynamicRE, (m, p1, spec, p3) => {
    if (!spec.startsWith(".")) return m;
    if (hasExt(spec)) return m;
    const dir = path.dirname(file);
    const replacement = chooseReplacement(spec, dir) || spec + ".js";
    changed = true;
    return p1 + `'${replacement}'` + p3;
  });

  if (changed && out !== src) {
    await fsp.writeFile(file, out, "utf8");
    return true;
  }
  return false;
}

async function run() {
  const summary = { filesScanned: 0, filesChanged: 0, changedFiles: [] };
  for (const t of targets) {
    const absT = path.resolve(t);
    const files = await walk(absT);
    for (const f of files) {
      summary.filesScanned++;
      const changed = await processFile(f);
      if (changed) {
        summary.filesChanged++;
        summary.changedFiles.push(f);
        console.log("patched:", f);
      }
    }
  }

  console.log("\nfix-import-extensions: done");
  console.log("scanned files:", summary.filesScanned);
  console.log("files changed:", summary.filesChanged);
  if (summary.filesChanged > 0)
    console.log("changed list:", summary.changedFiles.join("\n"));
  process.exit(0);
}

run().catch((err) => {
  console.error("error running fix-import-extensions:", err);
  process.exit(2);
});
