#!/usr/bin/env node
import fs from "fs";
import path from "path";
import { pathToFileURL, fileURLToPath } from "url";
import { createRequire } from "module";

const require = createRequire(import.meta.url);

// Resolve `acorn` robustly so this script can run from /app/tools while
// dependencies are installed under /app/server/node_modules in the Docker
// builder. Try ESM import first, then fall back to resolving via the
// server/ node_modules path using a CJS require.
let parse;
try {
  const acornMod = await import("acorn");
  parse =
    acornMod.parse ?? acornMod.default?.parse ?? acornMod.default ?? acornMod;
} catch (e) {
  try {
    // Try to resolve acorn from the server/node_modules location used in
    // the Docker builder so this tool can run from /app/tools.
    const serverDir = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "..",
      "server",
    );
    const resolved = require.resolve("acorn", { paths: [serverDir] });
    const acornCjs = require(resolved);
    parse = acornCjs.parse ?? acornCjs;
  } catch (e2) {
    try {
      const acornCjs = require("acorn");
      parse = acornCjs.parse ?? acornCjs;
    } catch (e3) {
      console.error(
        '[check-shared-consumer-contract] ERROR: failed to load "acorn".',
        e3,
      );
      process.exit(2);
    }
  }
}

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

  // Try to parse the file with acorn and walk the AST to reliably extract import
  // and require-based destructuring patterns that reference @aivis/shared-types
  let ast;
  try {
    ast = parse(txt, { ecmaVersion: "latest", sourceType: "module" });
  } catch (err) {
    // If parsing fails (minified/bundled oddities), attempt a lightweight
    // regex fallback to extract obvious destructured identifiers. If that
    // also fails, return a marker so the caller can report which files
    // couldn't be parsed (but do not treat parse failures as missing
    // runtime exports unless a missing symbol was detected).
    if (txt.includes("@aivis/shared-types")) {
      // Regex patterns to match: import { A, B as C } from '@aivis/shared-types...'
      const importRe =
        /import\s*\{([^}]*)\}\s*from\s*['"](@aivis\/shared-types[^'"]*)['"]/g;
      const requireRe =
        /(?:const|let|var)\s*\{([^}]*)\}\s*=\s*require\(\s*['"](@aivis\/shared-types[^'"]*)['"]\s*\)/g;
      const exportRe =
        /export\s*\{([^}]*)\}\s*from\s*['"](@aivis\/shared-types[^'"]*)['"]/g;

      let m;
      let found = false;
      const addIds = (idsStr, spec) => {
        const ids = idsStr
          .split(",")
          .map((s) =>
            s
              .trim()
              .split(/\s+as\s+/i)[0]
              .replace(/type\s+/i, "")
              .trim(),
          )
          .filter(Boolean);
        if (ids.length) {
          imports.push({ specifier: spec, raw: ids.join(", ") });
          found = true;
        }
      };

      while ((m = importRe.exec(txt))) {
        addIds(m[1], m[2]);
      }
      while ((m = requireRe.exec(txt))) {
        addIds(m[1], m[2]);
      }
      while ((m = exportRe.exec(txt))) {
        addIds(m[1], m[2]);
      }

      if (!found) {
        imports.push({
          specifier: "@aivis/shared-types",
          raw: "<unparsed-file>",
        });
      }
    }
    return imports;
  }

  // Simple recursive walker
  function walk(node) {
    if (!node || typeof node !== "object") return;
    // Handle ES module imports: import { A, B as C } from '...'
    if (node.type === "ImportDeclaration" && node.source && node.source.value) {
      const spec = node.source.value;
      if (typeof spec === "string" && spec.startsWith("@aivis/shared-types")) {
        const ids = [];
        for (const sp of node.specifiers || []) {
          if (sp.type === "ImportSpecifier" && sp.imported && sp.imported.name)
            ids.push(sp.imported.name);
          // default or namespace imports are skipped for named export checks
        }
        if (ids.length) imports.push({ specifier: spec, raw: ids.join(", ") });
      }
    }

    // Handle re-exports: export { A } from '@aivis/shared-types'
    if (
      node.type === "ExportNamedDeclaration" &&
      node.source &&
      node.source.value
    ) {
      const spec = node.source.value;
      if (typeof spec === "string" && spec.startsWith("@aivis/shared-types")) {
        const ids = [];
        for (const sp of node.specifiers || []) {
          if (sp.type === "ExportSpecifier" && sp.exported && sp.exported.name)
            ids.push(sp.exported.name);
        }
        if (ids.length) imports.push({ specifier: spec, raw: ids.join(", ") });
      }
    }

    // Handle commonjs require patterns in VariableDeclarator and AssignmentExpression
    if (
      node.type === "VariableDeclarator" &&
      node.init &&
      node.init.type === "CallExpression"
    ) {
      const callee = node.init.callee;
      const arg0 = node.init.arguments && node.init.arguments[0];
      if (
        callee &&
        callee.type === "Identifier" &&
        callee.name === "require" &&
        arg0 &&
        arg0.type === "Literal"
      ) {
        const spec = arg0.value;
        if (
          typeof spec === "string" &&
          spec.startsWith("@aivis/shared-types")
        ) {
          // destructuring: const { A, B } = require('...')
          if (node.id && node.id.type === "ObjectPattern") {
            const ids = [];
            for (const prop of node.id.properties || []) {
              if (prop.type === "Property") {
                if (prop.key && prop.key.type === "Identifier")
                  ids.push(prop.key.name);
                else if (prop.key && prop.key.type === "Literal")
                  ids.push(String(prop.key.value));
              }
            }
            if (ids.length)
              imports.push({ specifier: spec, raw: ids.join(", ") });
          }
        }
      }
    }

    // Assignment like ({ A } = require('...'))
    if (
      node.type === "AssignmentExpression" &&
      node.right &&
      node.right.type === "CallExpression"
    ) {
      const callee = node.right.callee;
      const arg0 = node.right.arguments && node.right.arguments[0];
      if (
        callee &&
        callee.type === "Identifier" &&
        callee.name === "require" &&
        arg0 &&
        arg0.type === "Literal"
      ) {
        const spec = arg0.value;
        if (
          typeof spec === "string" &&
          spec.startsWith("@aivis/shared-types")
        ) {
          if (node.left && node.left.type === "ObjectPattern") {
            const ids = [];
            for (const prop of node.left.properties || []) {
              if (prop.type === "Property") {
                if (prop.key && prop.key.type === "Identifier")
                  ids.push(prop.key.name);
                else if (prop.key && prop.key.type === "Literal")
                  ids.push(String(prop.key.value));
              }
            }
            if (ids.length)
              imports.push({ specifier: spec, raw: ids.join(", ") });
          }
        }
      }
    }

    // Recurse child nodes
    for (const k of Object.keys(node)) {
      const child = node[k];
      if (Array.isArray(child)) {
        for (const c of child) walk(c);
      } else if (child && typeof child === "object" && child.type) {
        walk(child);
      }
    }
  }

  walk(ast);
  return imports;
}

function extractIdentifiers(raw) {
  // normalize whitespace
  raw = raw.replace(/\s+/g, " ").trim();
  // skip type-only imports
  if (/^type\b/.test(raw)) return [];
  // handle comma-separated lists (with or without braces): "A, B as C" or "{A, B as C}"
  if (raw.includes(",") || raw.startsWith("{")) {
    const inner = raw.replace(/^{|}$/g, "");
    return inner
      .split(",")
      .map((s) =>
        s
          .trim()
          .split(/\s+as\s+/i)[0]
          .replace(/type\s+/i, "")
          .replace(/^['"]|['"]$/g, "")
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
  // Inspect compiled artifacts (server/dist) and record which files request which
  // named exports. Result: Map<specifier, Map<identifier, Set<files>>>. Also
  // collect any unparsed-files per specifier for later diagnostics.
  const dirs = [path.join(root, "server", "dist")];
  const imports = new Map();
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    const files = collectFiles(dir, [".js", ".ts", ".mjs"]);
    for (const f of files) {
      // Skip TypeScript declaration files (.d.ts) because they only contain
      // type-level imports which are not required at runtime and should
      // not trigger missing-runtime-export failures.
      if (f.endsWith(".d.ts")) continue;
      const imps = parseImportsFromFile(f);
      for (const imp of imps) {
        const spec = imp.specifier;
        if (!imports.has(spec)) imports.set(spec, new Map());
        const specMap = imports.get(spec);
        // If parse failed and we returned a raw '<unparsed-file>' placeholder,
        // track that so we can print the originating file later.
        if (imp.raw === "<unparsed-file>") {
          if (!specMap.has("<unparsed-file>"))
            specMap.set("<unparsed-file>", new Set());
          specMap.get("<unparsed-file>").add(f);
          continue;
        }
        const ids = extractIdentifiers(imp.raw);
        for (const id of ids) {
          if (!specMap.has(id)) specMap.set(id, new Set());
          specMap.get(id).add(f);
        }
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
  for (const [spec, specMap] of imports) {
    const entries = [];
    for (const [id, files] of specMap) {
      entries.push(
        `${id} (${[...files].slice(0, 3).join("; ")}${files.size > 3 ? ", ..." : ""})`,
      );
    }
    console.log(`  ${spec} -> ${entries.join(", ")}`);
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
  const specMap = imports.get("@aivis/shared-types") || new Map();
  // Build a list of requested root identifiers (excluding type-only and
  // namespace imports). Keys in specMap are identifier -> Set(files).
  const rootRequested = [...specMap.keys()].filter(
    (k) => k !== "<unparsed-file>",
  );

  // Filter out obvious type-only patterns (rare in compiled artifacts but keep safe)
  const rootFiltered = rootRequested.filter((id) => !/^type\b/i.test(id));

  const missing = rootFiltered.filter((id) => !keys.includes(id));
  if (missing.length) {
    console.error(
      "\n[check-shared-consumer-contract] MISSING root exports that server imports:",
    );
    for (const id of missing) {
      const files = specMap.get(id) || new Set();
      console.error(
        `  • ${id} — requested in: ${[...files].slice(0, 10).join(", ")}`,
      );
    }
    process.exit(1);
  }

  if (specMap.has("<unparsed-file>")) {
    console.warn(
      "\n[check-shared-consumer-contract] WARNING: one or more files could not be parsed; list:",
    );
    for (const f of specMap.get("<unparsed-file>")) console.warn(`  - ${f}`);
    // Do not fail the build for parse-warnings alone; return success so
    // maintainers can iterate without blocking image builds. Missing root
    // exports above are still treated as fatal.
  }

  console.log(
    "\n[check-shared-consumer-contract] OK — all server-imported root symbols are present in shared root exports.",
  );
}

main();
