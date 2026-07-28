import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const root = join(scriptDir, "..", "..");

const publicDir = join(root, "client", "public");
const distDir = join(root, "client", "dist");

mkdirSync(distDir, { recursive: true });

const files = ["_headers", "_redirects"];

let failed = false;

for (const f of files) {
  const src = join(publicDir, f);
  const dest = join(distDir, f);

  if (!existsSync(src)) {
    console.error(`missing required deploy file: ${src}`);
    failed = true;
    continue;
  }

  try {
    copyFileSync(src, dest);
    console.log(`copied ${src} -> ${dest}`);
  } catch (err) {
    console.error(`failed copying ${src} -> ${dest}`, err);
    failed = true;
  }
}

for (const f of files) {
  if (!existsSync(join(distDir, f))) {
    console.error(`verification failed: ${f} missing from dist`);
    failed = true;
  }
}

if (failed) {
  process.exitCode = 1;
}

// Generate a simple precache manifest for the service worker so it can
// pre-cache the hashed assets produced by Vite. This makes the SW robust
// across deployments and avoids precaching only index.html which can leave
// the app shell pointing at missing bundles when offline.
try {
  const { readdirSync, writeFileSync, statSync } = await import("node:fs");

  const assetsDir = join(distDir, "assets");
  const precache = new Set();

  // always include index and offline pages and redirects/headers
  precache.add("/");
  precache.add("/index.html");
  precache.add("/offline.html");
  files.forEach((f) => precache.add(`/${f}`));

  if (existsSync(assetsDir)) {
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        const st = statSync(full);
        if (st.isDirectory()) walk(full);
        else {
          // make path relative to dist root, with leading slash
          const rel =
            "/" + full.slice(distDir.length + 1).replace(/\\\\/g, "/");
          precache.add(rel);
        }
      }
    };
    walk(assetsDir);
  }

  const manifestPath = join(distDir, "precache-manifest.json");
  writeFileSync(
    manifestPath,
    JSON.stringify(
      { version: Date.now(), files: Array.from(precache) },
      null,
      2,
    ),
    "utf8",
  );
  console.log(`wrote precache manifest → ${manifestPath}`);
} catch (err) {
  console.warn("failed to write precache manifest:", err);
}
