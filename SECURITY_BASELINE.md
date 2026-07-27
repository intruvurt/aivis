SECURITY_BASELINE for AiVIS Cite Ledger
=====================================

This file documents the Phase 1 baseline required by the controlled production remediation.
It is intentionally procedural: run the commands locally (use npm.cmd on Windows), capture outputs, and paste them into the sections below.

Important: do NOT run `npm audit fix --force` or delete package-lock.json before following the ownership mapping.

PHASE 1 — BASELINE (commands to run locally from repo root)
-----------------------------------------------------------

Run these in PowerShell / CMD (use npm.cmd where shown to avoid $ path interpolation issues):

1. Full audit and top-level list

npm.cmd audit --json > .\tmp\npm-audit.json || npm.cmd audit > .\tmp\npm-audit.txt
npm.cmd ls --depth=0 > .\tmp\npm-ls-depth0.txt

Paste the following outputs (or attach the files):

- .\tmp\npm-audit.txt (or npm-audit.json)
- .\tmp\npm-ls-depth0.txt

2. ESLint ownership checks

npm.cmd pkg get devDependencies.eslint > .\tmp\pkg-root-eslint.txt
npm.cmd pkg get --workspaces devDependencies.eslint > .\tmp\pkg-workspaces-eslint.txt
npm.cmd why eslint > .\tmp\npm-why-eslint.txt
npm.cmd ls eslint --all > .\tmp\npm-ls-eslint-all.txt

Paste: pkg-root-eslint.txt, pkg-workspaces-eslint.txt, npm-why-eslint.txt, npm-ls-eslint-all.txt

3. High-value package ownership (for each run and paste output)

npm.cmd ls axios > .\tmp\npm-ls-axios.txt
npm.cmd ls sharp > .\tmp\npm-ls-sharp.txt
npm.cmd ls @hono/node-server > .\tmp\npm-ls-hono.txt
npm.cmd ls @opentelemetry/core > .\tmp\npm-ls-opentelemetry-core.txt
npm.cmd ls @solana/web3.js > .\tmp\npm-ls-solana.txt
npm.cmd ls @modelcontextprotocol/sdk > .\tmp\npm-ls-mcp-sdk.txt

Paste those files.

4. Lockfile sanity (do not delete yet)

git status --porcelain
git diff -- package.json package-lock.json || true

Paste or attach diffs if you've run any non-forcing fixes.

PHASE 1 — DOCUMENT (fill this section with the outputs you captured)
-------------------------------------------------------------------

- Date run: ______________________
- Machine: ______________________
- Node: run `node -v` → ______________________
- npm: run `npm -v` → ______________________

Vulnerability summary (copy/paste from npm audit)

- Total vulnerabilities: __________
- High / Critical count: _________
- Major packages flagged (list): _______________________________________

Top-level packages (npm ls --depth=0)

(paste content of .\tmp\npm-ls-depth0.txt here)

ESLint ownership

(paste contents of pkg-root-eslint.txt and pkg-workspaces-eslint.txt and npm-why-eslint.txt here)

High-value packages ownership

(paste each corresponding .\tmp file contents here)

PHASE 1 — PER-PACKAGE TEMPLATE
--------------------------------

For each HIGH/CRITICAL package, copy this template and fill.

Package: <package-name>
Severity: <high|critical>
Dependency path (from npm why / ls):
(paste the path tree)
Direct or transitive: <Direct|Transitive>
Declared in (workspace/package.json): <root|server|client|workers/...>
Runtime impact (server|client|worker|dev-only):
Reachable from user input? <yes|no|unknown — describe>
Patched compatible versions available?: <yes|no — list version>
Recommended first action: <upgrade parent | upgrade direct | override (last resort) | monitor>
Notes / risk: <short explanation>

PHASE 2 & PHASE 3 (instructions)
--------------------------------

- For Direct dependencies: prefer targeted minor/patch upgrade; run build & tests; then docker build.
- For Transitive: upgrade the parent package (owner) first. If parent has no patch, open issue with upstream and consider narrow override as temporary mitigation.
- For dev-only: defer until next maintenance window unless it affects production builds.

VALIDATION GATE
---------------

After each change (per package or family):

npm.cmd --workspace shared run build
npm.cmd --prefix server run build:server
npm.cmd --prefix client run build

Then Docker (on a machine with Docker):

docker build -f ops/docker/Dockerfile --no-cache -t aivis:prod .

Stop and revert if TypeScript or Docker fails.

FINAL REPORT (what I will produce after you paste outputs)
---------------------------------------------------------

- Vulnerabilities before
- Ownership mapping for high/critical
- Exact small changes applied (OLD -> NEW)
- Commands used
- Vulnerabilities after
- Remaining issues and accepted risks

Contact
-------

When you have the requested command outputs, paste them here or attach the .\tmp files.
I will produce the Phase 1 baseline report and proceed with Phase 2 mapping.

EOF
