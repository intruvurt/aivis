/**
 * Emergency codemod: revert '@shared/*' and mangled '../@shared/*.js' import
 * specifiers in server source back to correct relative ESM paths
 * ('@shared/types' style).
 *
 * Why: the server builds with plain `tsc` (no tsc-alias) and runs under Node
 * ESM. TypeScript `paths` aliases are type-level only — emitted JS keeps the
 * literal '@shared/...' specifier, which Node cannot resolve at runtime
 * (ERR_MODULE_NOT_FOUND on boot). Relative specifiers with explicit .js
 * extensions are the only form that works in this build pipeline.
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative, posix, sep } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverRoot = join(__dirname, "..");
const repoRoot = join(serverRoot, "..");
const sharedDir = join(repoRoot, "shared");

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name.startsWith("."))
      continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) yield* walk(full);
    else if (/\.(ts|tsx|mts)$/.test(name)) yield full;
  }
}

// Matches: from '@shared/x', from '../@shared/x.js', from '../../@shared/x.js', etc.
// in both import and export-from forms, single or double quotes.
const SPEC_RE =
  /((?:import|export)[^'"]*?from\s*)(['"])((?:\.\.\/)*)@shared\/([^'"]+)\2/g;

let filesChanged = 0;
let specsChanged = 0;

for (const file of walk(serverRoot)) {
  const src = readFileSync(file, "utf8");
  if (!src.includes("@shared/")) continue;

  const fileDir = dirname(file);
  const next = src.replace(SPEC_RE, (_m, prefix, quote, _dots, rest) => {
    // Target file inside shared/: ensure explicit .js for NodeNext ESM.
    let target = rest;
    if (!/\.(js|json)$/.test(target)) target = `${target}.js`;
    let rel = relative(fileDir, join(sharedDir, target))
      .split(sep)
      .join(posix.sep);
    if (!rel.startsWith(".")) rel = `./${rel}`;
    specsChanged++;
    return `${prefix}${quote}${rel}${quote}`;
  });

  if (next !== src) {
    writeFileSync(file, next, "utf8");
    filesChanged++;
  }
}

console.log(
  `Rewrote ${specsChanged} import specifier(s) across ${filesChanged} file(s).`,
);
