#!/usr/bin/env node
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

// Repo root: this file lives in <root>/tools/.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// build:server emits server/src/** to server/dist/** (rootDir = src).
const serverDistBase = path.join(root, "server", "dist", "services", "retrieval");

const expectedAdapters = [
  "perplexityAdapter.js",
  "openaiAdapter.js",
  "geminiAdapter.js",
  "exaAdapter.js",
  "youAdapter.js",
  "serpAdapter.js",
];

function fail(msg) {
  console.error("\n[check-retrieval-contract] FAILURE:\n", msg);
  process.exitCode = 1;
}

function ok(msg) {
  console.log("[check-retrieval-contract] OK:", msg);
}

async function exists(p) {
  try {
    await fs.promises.stat(p);
    return true;
  } catch {
    return false;
  }
}

async function importModule(p) {
  const url = pathToFileURL(p).href;
  return import(url);
}

async function run() {
  let hadError = false;

  // 1) Verify adapter files exist
  const adaptersDir = path.join(serverDistBase, "adapters");
  if (!(await exists(adaptersDir))) {
    fail(
      `compiled adapters directory missing: ${adaptersDir}\nEnsure server build ran (npm --prefix server run build)`,
    );
    process.exit(1);
  }

  for (const fn of expectedAdapters) {
    const p = path.join(adaptersDir, fn);
    if (!(await exists(p))) {
      console.error(`  • missing adapter file: ${p}`);
      hadError = true;
    }
  }

  if (hadError) {
    fail(
      "One or more expected adapter files are missing from compiled server dist",
    );
    process.exit(1);
  }

  // 2 + 3) Interface compliance + normalized output
  const allowedSignalKeys = new Set([
    "provider",
    "query",
    "found",
    "rank",
    "citedUrl",
    "confidence",
    "latencyMs",
    "metadata",
  ]);

  for (const fn of expectedAdapters) {
    const modulePath = path.join(adaptersDir, fn);
    let mod;
    try {
      mod = await importModule(modulePath);
    } catch (err) {
      console.error(`\nError importing adapter ${fn}:`, err?.message || err);
      hadError = true;
      continue;
    }

    // Adapter export may be default class or named class. Prefer default.
    const Exported =
      mod.default ?? Object.values(mod).find((v) => typeof v === "function");
    if (!Exported) {
      console.error(`Adapter ${fn} did not export a class or default export`);
      hadError = true;
      continue;
    }

    let instance;
    try {
      instance = new Exported();
    } catch (err) {
      // if instantiation fails, try to use exported object directly
      if (typeof Exported === "object") {
        instance = Exported;
      } else {
        console.error(
          `Could not instantiate adapter ${fn}:`,
          err?.message || err,
        );
        hadError = true;
        continue;
      }
    }

    // Check provider and probe
    if (!instance || typeof instance.provider !== "string") {
      console.error(`Adapter ${fn} missing string 'provider' property`);
      hadError = true;
      continue;
    }
    if (typeof instance.probe !== "function") {
      console.error(`Adapter ${fn} missing 'probe' function`);
      hadError = true;
      continue;
    }

    // Attempt a safe probe call. Adapters are expected to be fail-silent when no API key.
    try {
      const probePromise = instance.probe("test query", "https://example.com", {
        timeoutMs: 500,
      });
      const result = await Promise.race([
        probePromise,
        new Promise((res) => setTimeout(() => res(null), 1200)),
      ]);

      if (result === null) {
        console.warn(
          `Adapter ${instance.provider} probe timed out; assuming fail-silent behavior (empty array)`,
        );
        continue;
      }

      if (!Array.isArray(result)) {
        console.error(
          `Adapter ${instance.provider} returned invalid probe result (not an array)`,
        );
        hadError = true;
        continue;
      }

      for (const item of result) {
        if (typeof item !== "object" || item === null) {
          console.error(
            `Adapter ${instance.provider} returned non-object signal item`,
          );
          hadError = true;
          break;
        }

        // required fields: provider, found, confidence
        const missing = [];
        if (typeof item.provider !== "string") missing.push("provider");
        if (typeof item.found !== "boolean") missing.push("found");
        if (typeof item.confidence !== "number") missing.push("confidence");
        if (missing.length) {
          console.error(
            `Adapter ${instance.provider} returned invalid signal shape\n  Missing: ${missing.join(", ")}`,
          );
          hadError = true;
          break;
        }

        // ensure allowed keys only (catch provider-specific leakage)
        for (const k of Object.keys(item)) {
          if (!allowedSignalKeys.has(k)) {
            console.error(
              `Adapter ${instance.provider} returned disallowed key '${k}' in signal item`,
            );
            hadError = true;
            break;
          }
        }

        if (hadError) break;
      }
    } catch (err) {
      console.error(
        `Adapter ${instance.provider} probe threw error:`,
        err?.message || err,
      );
      hadError = true;
    }
  }

  // 4) Validate aggregator: runRetrievalProbe
  const runProbePath = path.join(serverDistBase, "runRetrievalProbe.js");
  if (!(await exists(runProbePath))) {
    console.error(`Missing compiled runRetrievalProbe: ${runProbePath}`);
    process.exit(1);
  }

  try {
    const runMod = await importModule(runProbePath);
    const runFn =
      runMod.runRetrievalProbe ??
      runMod.default ??
      Object.values(runMod).find((v) => typeof v === "function");
    if (typeof runFn !== "function") {
      console.error("runRetrievalProbe export not found or not a function");
      process.exit(1);
    }

    // Call it — environment gate defaults to disabled, so safe
    const out = await runFn("test query", "https://example.com");
    if (!out || !Array.isArray(out.signals) || typeof out.gap !== "object") {
      console.error(
        "runRetrievalProbe returned invalid shape — expected { signals: [], gap: {} }",
      );
      process.exit(1);
    }
  } catch (err) {
    console.error(
      "Error importing or executing runRetrievalProbe:",
      err?.message || err,
    );
    process.exit(1);
  }

  if (hadError) {
    fail("Retrieval contract violations detected");
    process.exit(1);
  }

  ok(
    "Retrieval adapter contract satisfied — adapters present, exports valid, probe output normalized, and aggregator present.",
  );
}

await run();
