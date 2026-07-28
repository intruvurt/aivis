import { copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const publicDir = join(root, "client", "public");
const distDir = join(root, "client", "dist");

const files = ["_headers", "_redirects"];

for (const f of files) {
  const src = join(publicDir, f);
  const dest = join(distDir, f);
  if (existsSync(src)) {
    try {
      copyFileSync(src, dest);
      console.log(`copied ${src} -> ${dest}`);
    } catch (err) {
      console.error(`failed to copy ${src} -> ${dest}:`, err);
      process.exitCode = 1;
    }
  } else {
    console.warn(`source not found: ${src} (skipping)`);
  }
}
