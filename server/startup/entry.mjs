#!/usr/bin/env node
/* eslint-env node */
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { existsSync } from "node:fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverRoot = path.resolve(__dirname, ".."); // server/

function abs(p) {
  return path.resolve(serverRoot, p);
}

async function tryImport(filePath) {
  try {
    const url = pathToFileURL(filePath).href;
    await import(url);
    console.log(`[startup] Imported: ${filePath}`);
    return true;
  } catch (err) {
    console.error(`[startup] Import failed: ${filePath}`, err?.stack || err);
    return false;
  }
}

async function main() {
  // Candidate instrumentation paths (relative to server root)
  const instrCandidates = [
    "dist/instrument.js",
    "dist/server/instrument.js",
    "dist/server/src/instrument.js",
  ];

  // If caller provided a specific instrumentation path as ENV, prefer it
  if (process.env.AIVIS_INSTRUMENT_PATH) {
    const p = abs(process.env.AIVIS_INSTRUMENT_PATH);
    if (existsSync(p)) await tryImport(p);
  } else {
    for (const rel of instrCandidates) {
      const p = abs(rel);
      if (existsSync(p)) {
        const ok = await tryImport(p);
        if (ok) break;
      }
    }
  }

  // If a main file was passed as argument, use it (this mirrors prior CLI)
  const argMain = process.argv[2];
  const serverCandidates = argMain
    ? [argMain]
    : ["dist/server.js", "dist/server/server.js", "dist/server/src/server.js"];

  for (const rel of serverCandidates) {
    const p = abs(rel);
    if (existsSync(p)) {
      const ok = await tryImport(p);
      if (ok) return;
      // if import failed, exit with non-zero
      process.exitCode = 1;
      return;
    }
  }

  console.error(
    "[startup] No server entry point found. Tried:",
    serverCandidates.join(", "),
  );
  process.exit(1);
}

main();
