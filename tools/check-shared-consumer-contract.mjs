#!/usr/bin/env node
import fs from "fs";
import path from "path";
import { pathToFileURL, fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");

function collectFiles(dir, exts = [".js", ".ts"]) {
  const out = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      out.push(...collectFiles(p, exts));
    } else if (exts.includes(path.extname(e.name))) {
      out.push(p);
    }
  }
  return out;
}

function parseImportsFromFile(filePath) {
  const txt = fs.readFileSync(filePath, "utf8");
  const imports = [];

  // Conservative, line-oriented parsing to avoid matching huge minified blocks
  // or concatenated fragments introduced by compiled artifacts.
  const identifierRe = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
  const maxRawLen = 200; // drop overly long matched groups

  const lines = txt.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.includes("@aivis/shared-types")) continue;

    // Build a small window around the match to capture multi-line imports but
    // avoid scanning the entire file which can match unrelated tokens.
    const start = Math.max(0, i - 2);
    const end = Math.min(lines.length - 1, i + 2);
    const window = lines.slice(start, end + 1).join(" ");

    // Try ES module import pattern: import { A, B as C } from '@aivis/shared-types' or default import
    let m;
    const esImportRe =
      /import\s+([^;]+?)\s+from\s+['"](@aivis\/shared-types(?:\/[^'"\\]+)?)['"]/;
    if ((m = esImportRe.exec(window))) {
      let rawNames = (m[1] || "").trim();
      const spec = m[2];
      if (rawNames.length > 0 && rawNames.length <= maxRawLen) {
        // Normalize and extract candidates
        let candidates = [];
        if (rawNames.startsWith("{")) {
          const inner = rawNames.replace(/^\{\s*|\s*\}$/g, "");
          candidates = inner.split(",").map((s) => s.split("as")[0].trim());
        } else if (rawNames.startsWith("*")) {
          candidates = [];
        } else {
          candidates = rawNames.split(",").map((s) => s.split("as")[0].trim());
        }
        const ids = candidates.filter((c) => identifierRe.test(c));
        if (ids.length) imports.push({ specifier: spec, raw: ids.join(", ") });
      }
    }

    // Try require destructuring: const { A, B } = require('@aivis/shared-types')
    const reqRe =
      /(?:const|let|var)\s+\{([^}]+)\}\s*=\s*require\(['"](@aivis\/shared-types(?:\/[^'"\\]+)?)['"]\)/;
    if ((m = reqRe.exec(window))) {
      const inner = (m[1] || "").trim();
      const spec = m[2];
      if (inner.length > 0 && inner.length <= maxRawLen) {
        const candidates = inner
          .split(",")
          .map((s) => s.split(":")[0].split("as")[0].trim());
        const ids = candidates.filter((c) => identifierRe.test(c));
        if (ids.length) imports.push({ specifier: spec, raw: ids.join(", ") });
      }
    }

    // export { A } from '@aivis/shared-types'
    const expRe =
      /export\s+\{([^}]+)\}\s+from\s+['"](@aivis\/shared-types(?:\/[^'"\\]+)?)['"]/;
    if ((m = expRe.exec(window))) {
      const inner = (m[1] || "").trim();
      const spec = m[2];
      if (inner.length > 0 && inner.length <= maxRawLen) {
        const candidates = inner.split(",").map((s) => s.split("as")[0].trim());
        const ids = candidates.filter((c) => identifierRe.test(c));
        if (ids.length) imports.push({ specifier: spec, raw: ids.join(", ") });
      }
    }
  }

  return imports;
}

function extractIdentifiers(raw) {
  // normalize whitespace
  raw = raw.replace(/\s+/g, " ").trim();
  // skip type-only imports
  if (/^type\b/.test(raw)) return [];
  // handle: { A, B as C }
  if (raw.startsWith("{")) {
    return raw
      .replace(/^{|}$/g, "")
      .split(",")
      .map((s) =>
        s
          .split(" as ")[0]
          .replace(/type\s+/g, "")
          .trim(),
      )
      .filter(Boolean);
  }
  // handle namespace import: * as ns
  if (raw.startsWith("*")) return [];
  // single default or named
  return [
    raw
      .replace(/type\s+/g, "")
      .split(" as ")[0]
      .trim(),
  ];
}

function collectServerImports() {
  // Only inspect compiled artifacts (server/dist) to avoid source-level noise.
  const dirs = [path.join(root, "server", "dist")];
  const imports = new Map();
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    const files = collectFiles(dir, [".js", ".ts", ".mjs"]);
    for (const f of files) {
      const imps = parseImportsFromFile(f);
      for (const imp of imps) {
        const ids = extractIdentifiers(imp.raw);
        const spec = imp.specifier;
        if (!imports.has(spec)) imports.set(spec, new Set());
        for (const id of ids) imports.get(spec).add(id);
      }
    }
  }
  return imports;
}

async function main() {
  const imports = collectServerImports();
  console.log(
    "[check-shared-consumer-contract] Collected imports from server:",
  );
  for (const [spec, ids] of imports) {
    console.log(`  ${spec} -> ${[...ids].join(", ")}`);
  }

  // Load shared root exports
  const sharedIndex = path.join(root, "shared", "dist", "index.js");
  let shared;
  try {
    shared = await import(pathToFileURL(sharedIndex).href);
  } catch (err) {
    console.error(
      "[check-shared-consumer-contract] ERROR: could not import shared/dist/index.js",
      err.message,
    );
    process.exit(2);
  }
  const keys = Object.keys(shared);
  console.log("\n[check-shared-consumer-contract] Shared root exports:");
  console.log(" ", keys.join(", "));

  // Compare server imports that target the package root (specifier exactly '@aivis/shared-types')
  const rawRootImports = imports.get("@aivis/shared-types") || new Set();
  // Filter out type-only imports (TypeScript `import type { ... }` or `type { ... }` patterns)
  const rootImports = new Set();
  for (const raw of rawRootImports) {
    // if the raw string contains 'type' token, skip — it's a type-only import
    if (
      /^type\s+/i.test(raw) ||
      /^\{\s*type\s+/i.test(raw) ||
      /\btype\s*\{/.test(raw)
    )
      continue;
    rootImports.add(raw);
  }
  const missing = [];
  for (const id of rootImports) {
    if (!keys.includes(id)) missing.push(id);
  }
  if (missing.length) {
    console.error(
      "\n[check-shared-consumer-contract] MISSING root exports that server imports:",
    );
    missing.forEach((m) => console.error("  •", m));
    process.exit(1);
  }

  console.log(
    "\n[check-shared-consumer-contract] OK — all server-imported root symbols are present in shared root exports.",
  );
}

main();
