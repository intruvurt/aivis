#!/usr/bin/env node
import fs from "fs";
import path from "path";
import { pathToFileURL, fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");

function collectFiles(dir, exts = ['.ts']) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...collectFiles(p, exts));
    else if (exts.includes(path.extname(e.name))) out.push(p);
  }
  return out;
}

function readDeclTypes() {
  const typesDir = path.join(root, 'shared', 'dist', 'types');
  if (!fs.existsSync(typesDir)) {
    console.error('[check-shared-declaration-vs-runtime] missing types dir', typesDir);
    process.exit(2);
  }
  const files = collectFiles(typesDir, ['.ts']);
  let out = '';
  for (const f of files) {
    out += '\n' + fs.readFileSync(f, 'utf8');
  }
  return out;
}

function parseDeclaredNames(txt) {
  const names = new Set();
  // export const NAME
  const constRe = /export\s+const\s+([A-Za-z0-9_]+)/g;
  // export function NAME
  const funcRe = /export\s+function\s+([A-Za-z0-9_]+)/g;
  // export class NAME
  const classRe = /export\s+class\s+([A-Za-z0-9_]+)/g;
  // export enum NAME
  const enumRe = /export\s+enum\s+([A-Za-z0-9_]+)/g;
  // export type { A, B }
  const exportRe = /export\s+\{([\s\S]+?)\}\s*;/g;

  let m;
  while ((m = constRe.exec(txt))) names.add(m[1]);
  while ((m = funcRe.exec(txt))) names.add(m[1]);
  while ((m = classRe.exec(txt))) names.add(m[1]);
  while ((m = enumRe.exec(txt))) names.add(m[1]);
  // named exports like: export { A, B } from './foo'
  while ((m = exportRe.exec(txt))) {
    const parts = m[1]
      .split(",")
      .map((s) => s.split(" as ")[0].trim())
      .filter(Boolean);
    for (const p of parts) names.add(p);
  }
  return names;
}

async function main() {
  const txt = readDeclTypes();
  const declNames = parseDeclaredNames(txt);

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
