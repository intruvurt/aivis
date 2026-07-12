#!/usr/bin/env node
const fs = require("fs");
const path = require("path");

function log(...args) {
  console.log("[link-shared-local]", ...args);
}

const root = process.cwd();
const sharedDist = path.join(root, "shared", "dist");
const sharedPkg = path.join(root, "shared", "package.json");
const target = path.join(
  root,
  "server",
  "node_modules",
  "@aivis",
  "shared-types",
);

try {
  if (!fs.existsSync(sharedDist)) {
    log("shared/dist not found. Run `npm --prefix shared run build` first.");
    process.exitCode = 2;
    process.exit();
  }

  // Ensure target path
  fs.mkdirSync(target, { recursive: true });

  // Copy dist folder into target/dist
  const destDist = path.join(target, "dist");
  try {
    // Node 16+ has fs.cpSync
    if (fs.cpSync) {
      fs.cpSync(sharedDist, destDist, { recursive: true });
    } else {
      // fallback: manual copy
      const copyRecursive = (src, dest) => {
        if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
        for (const name of fs.readdirSync(src)) {
          const srcPath = path.join(src, name);
          const destPath = path.join(dest, name);
          const st = fs.statSync(srcPath);
          if (st.isDirectory()) copyRecursive(srcPath, destPath);
          else fs.copyFileSync(srcPath, destPath);
        }
      };
      copyRecursive(sharedDist, destDist);
    }
  } catch (err) {
    log("Failed copying dist:", err);
    process.exitCode = 3;
    process.exit();
  }

  // Copy package.json so Node resolver can read exports/types
  if (fs.existsSync(sharedPkg)) {
    fs.copyFileSync(sharedPkg, path.join(target, "package.json"));
  }

  log("Linked shared/dist ->", destDist);
  log("Wrote package.json ->", path.join(target, "package.json"));
} catch (err) {
  console.error("Unexpected error in link-shared-local:", err);
  process.exitCode = 1;
}
