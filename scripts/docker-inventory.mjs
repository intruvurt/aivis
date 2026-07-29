#!/usr/bin/env node
import fs from "fs/promises";
import path from "path";

async function findDockerfiles(dir) {
  const results = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      // skip node_modules and dist folders to keep inventory fast
      if (
        ent.name === "node_modules" ||
        ent.name === "dist" ||
        ent.name === ".git"
      )
        continue;
      results.push(...(await findDockerfiles(full)));
    } else if (ent.isFile() && ent.name === "Dockerfile") {
      results.push(full);
    }
  }
  return results;
}

function parseFromLines(content) {
  const lines = content.split(/\r?\n/);
  const froms = [];
  const re = /^FROM\s+([^\s]+)(?:\s+AS\s+.+)?/i;
  for (const l of lines) {
    const m = l.match(re);
    if (m) froms.push(m[1].trim());
  }
  return froms;
}

function analyzeImage(img) {
  // Detect digest pinned images
  if (img.includes("@sha256:")) return { base: img, status: "pinned (digest)" };

  // detect dynamic / templated images
  if (img.includes("$") || img.includes("${"))
    return { base: img, status: "WARNING dynamic image" };

  // determine tag presence: find last ':' after last '/'
  const lastSlash = img.lastIndexOf("/");
  const lastColon = img.lastIndexOf(":");
  if (lastColon <= lastSlash) {
    return { base: img, status: "WARNING floating tag (no tag specified)" };
  }
  const tag = img.slice(lastColon + 1);
  if (!tag || tag === "latest")
    return { base: img, status: "WARNING floating tag" };

  return { base: img, status: "tagged" };
}

async function main() {
  const root = process.cwd();
  const dockerfiles = await findDockerfiles(root);
  dockerfiles.sort();

  const reportLines = [];
  reportLines.push("Docker Inventory Report");
  reportLines.push("Generated: " + new Date().toISOString());
  reportLines.push("");

  if (dockerfiles.length === 0) {
    reportLines.push("No Dockerfile files found in repository.");
  }

  for (const df of dockerfiles) {
    let rel = path.relative(root, df).replaceAll("\\\\", "/");
    reportLines.push(rel);
    try {
      const content = await fs.readFile(df, "utf8");
      const froms = parseFromLines(content);
      if (froms.length === 0) {
        reportLines.push("  No FROM lines found");
      }
      for (const f of froms) {
        const info = analyzeImage(f);
        reportLines.push(`  Base: ${info.base}`);
        reportLines.push(`  Status: ${info.status}`);
        reportLines.push("");
      }
    } catch (e) {
      reportLines.push("  ERROR reading file: " + String(e));
    }
  }

  const out = reportLines.join("\n");
  // write to disk for CI artifact
  try {
    await fs.writeFile(
      path.join(root, "docker-inventory-report.txt"),
      out,
      "utf8",
    );
  } catch (e) {
    // ignore
  }
  console.log(out);
}

main().catch((e) => {
  console.error("Inventory failed:", e);
  process.exitCode = 2;
});
