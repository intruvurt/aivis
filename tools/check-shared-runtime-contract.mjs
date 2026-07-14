#!/usr/bin/env node
/**
 * check-shared-runtime-contract.mjs
 *
 * Validates that every symbol the server imports from @aivis/shared-types/server
 * is actually present in the built JS at runtime — NOT just in TypeScript declarations.
 *
 * Run BEFORE docker build and AFTER `npm --prefix shared run build`.
 *
 * Why this exists:
 *   The shared package has a split-brain contract: package.json exports map
 *   `./server` to types: ./dist/index.d.ts (the full large declaration file) but
 *   node: ./dist/server-index.js (hand-crafted JS shims). TypeScript compilation
 *   passes because the .d.ts is ahead of the JS shims. Railway crashes because Node
 *   loads the JS shims, not the .d.ts. This script catches the gap before Docker.
 *
 * Usage:
 *   node tools/check-shared-runtime-contract.mjs
 */

import { createRequire } from "module";
import { pathToFileURL } from "url";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

// Load from the local dist directly (no npm resolution needed — works in CI
// before node_modules are fully linked, as long as shared build ran first).
const serverIndexPath = path.join(root, "shared", "dist", "server-index.js");
const serverIndexUrl = pathToFileURL(serverIndexPath).href;

let shared;
try {
  shared = await import(serverIndexUrl);
} catch (err) {
  console.error(
    "[check-shared-runtime-contract] FATAL: could not import shared/dist/server-index.js\n",
    err.message,
  );
  process.exit(1);
}

// ── Required exports ──────────────────────────────────────────────────────────
// Every symbol here MUST be present in the JS runtime. Add new entries whenever
// server code starts importing a new symbol from @aivis/shared-types/server.
const required = [
  // Tier system
  "CANONICAL_TIERS",
  "TIER_LIMITS",
  "TIER_HIERARCHY",
  "TRIAL_LIMIT_MODIFIER",
  "uiTierFromCanonical",
  "getTierLimits",
  "getTierLimitsForUser",
  "getTierDisplayName",
  "UI_DISPLAY_NAMES",

  // Billing / pricing
  "PRICING",
  "CANONICAL_TIER_PRICING",
  "CANONICAL_BILLING_PLANS",
  "BILLING_FEATURE_REQUIRED_PLAN",
  "WEBHOOK_EVENT_TYPES",
  "hasPlanFeature",
  "findPlanByStripePriceId",
  "getPlanPriceId",

  // Access control
  "meetsMinimumTier",

  // Forensic / scheduling / dataset constants
  "META_TAG_CHAR_REQUIREMENTS",
  "CITATION_PRESET_HOURS",
  "DATASET_VERTICALS",

  // Other runtime values
  "MILESTONES",
  "TOOL_CREDIT_COSTS",
];

// ── Structural shape checks ───────────────────────────────────────────────────
// These verify not just presence but that the value has the expected structure.
const shapeChecks = [
  {
    key: "CANONICAL_TIER_PRICING",
    check: (v) =>
      v &&
      typeof v.starter === "object" &&
      typeof v.starter.monthlyUsd === "number",
    hint: "expected { starter: { monthlyUsd: number, ... }, ... }",
  },
  {
    key: "PRICING",
    check: (v) =>
      v &&
      typeof v.starter === "object" &&
      typeof v.starter.billing === "object" &&
      typeof v.starter.billing.monthly === "number",
    hint: "expected { starter: { billing: { monthly: number }, ... }, ... }",
  },
  {
    key: "TIER_LIMITS",
    check: (v) =>
      v &&
      typeof v.observer === "object" &&
      typeof v.observer.scansPerMonth === "number",
    hint: "expected { observer: { scansPerMonth: number }, ... }",
  },
  {
    key: "TIER_HIERARCHY",
    check: (v) =>
      v &&
      typeof v.observer === "number" &&
      typeof v.signal === "number" &&
      v.signal > v.starter,
    hint: "expected { observer: 0, starter: 1, ..., signal: 3, ... }",
  },
  {
    key: "DATASET_VERTICALS",
    check: (v) => v && typeof v.ai_governance === "object",
    hint: "expected { ai_governance: { name, description, ... }, ... }",
  },
  {
    key: "CITATION_PRESET_HOURS",
    check: (v) => v && typeof v.daily === "number" && v.daily === 24,
    hint: "expected { daily: 24, weekly: 168, ... }",
  },
  {
    key: "META_TAG_CHAR_REQUIREMENTS",
    check: (v) =>
      v &&
      typeof v.title === "object" &&
      typeof v.title.min === "number",
    hint: "expected { title: { min, max }, description: { min, max } }",
  },
];

// ── Run checks ────────────────────────────────────────────────────────────────
let failed = false;

const missing = required.filter((key) => !(key in shared));
if (missing.length) {
  console.error(
    "\n[check-shared-runtime-contract] MISSING runtime exports:\n",
    missing.map((k) => `  • ${k}`).join("\n"),
    "\n\nThese exist in TypeScript declarations but are absent from the JS shims.",
    "\nAdd them to shared/src/plans.js, shared/src/tiers.js, or shared/src/billing.js",
    "\nthen run: npm --prefix shared run build\n",
  );
  failed = true;
}

const shapeFails = [];
for (const { key, check, hint } of shapeChecks) {
  if (key in shared && !check(shared[key])) {
    shapeFails.push(`  • ${key}: ${hint}`);
  }
}
if (shapeFails.length) {
  console.error(
    "\n[check-shared-runtime-contract] SHAPE MISMATCH — exports present but wrong structure:\n",
    shapeFails.join("\n"),
    "\n",
  );
  failed = true;
}

if (failed) process.exit(1);

console.log(
  `[check-shared-runtime-contract] OK — all ${required.length} required exports present with correct shape`,
);
