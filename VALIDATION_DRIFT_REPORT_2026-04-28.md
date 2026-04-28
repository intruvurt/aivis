# Validation Drift Report — 2026-04-28

## Scope validated

- Endpoints/routes registration health via static smoke checks.
- Core gate completeness for analyze flow and evidence pipeline.
- Script/tool integrity (package scripts resolve to real files).
- System-truth contract checks from existing repo validator.

## Commands executed

1. `npm run smoke:wiring:static`
2. `npm run audit:system-truth`
3. `npm run smoke:analyze`
4. `npm run smoke:features`
5. `npm run smoke:analyze:tiers`
6. `npm run smoke:visibility:gate`
7. `npm run queue:inspect`
8. `npm run queue:replay`
9. `npm run smoke:prod:crawl`
10. Node script resolution check against `package.json` scripts

## Results summary

### ✅ Real and wired

- Static platform wiring reports pass for client routes, server endpoints, and webMCP tools.
- Canonical tier keys and `TIER_LIMITS` contract are present in shared types.
- Core route/middleware files for auth, usage gate, and increment usage are present.
- Forensic evidence pipeline contains explicit writes to both `citation_ledger` and `visibility_registry` and includes citation-gap handling (`mentioned = TRUE AND cited = FALSE`).
- All node-based scripts referenced in root `package.json` now resolve to existing files.

### ⚠️ Drift / breakage detected

- `smoke:analyze` reported middleware-order drift for `/api/analyze` relative to canonical requirement (`authRequired -> usageGate -> incrementUsage`).
  - Current route includes additional guards and does **not** include `incrementUsage` in middleware chain declaration.
- `audit:system-truth` reported:
  - pricing endpoint contract unavailable (`/api/payment/pricing`), and
  - invalid token refresh contract did not verify as expected in current environment.

## Intent alignment assessment

- Intent is **mostly aligned** with evidence-based pipeline architecture (ledger/registry derivation present, gate modules present).
- Zero-drift status is **not** achieved due to `/api/analyze` gate ordering divergence and unresolved system-truth validator issues above.

## Net status

**NOT zero drift** (action required).
