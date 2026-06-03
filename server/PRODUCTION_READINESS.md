Production Readiness Audit , End-to-End

Purpose
- Automated checklist and lightweight orchestration to validate that the codebase is production-ready for a deployment that touches the benchmarking/cohort and public audit surface.

What this covers
- Static checks: TypeScript typecheck, lint, tests
- Build: server and client builds
- Migration sanity: dry-run canonical SQL migrations + create-if-not-exists checks
- Determinism checks: `verify:determinism` and `verify:audit-trace-determinism`
- Smoke end-to-end: run a smoke analyze compiler test (non-destructive)
- Optional: Trigger a live re-scan and save cohort snapshot + export/compare

Quick commands
- Typecheck:
  - `npm.cmd --prefix server run typecheck`
- Lint (server):
  - `npm.cmd --prefix server run lint`
- Build server and client:
  - `npm.cmd --prefix server run build`
  - `npm.cmd --prefix client run build`
- Run migration dry-run:
  - `npm.cmd --prefix server run db:migrate:canonical:dry`
- Verify determinism:
  - `npm.cmd --prefix server run verify:determinism`
  - `npm.cmd --prefix server run verify:audit-trace-determinism`
- Smoke analyze:
  - `npm.cmd --prefix server run smoke:analyze:e2e`

Optional automated flow (Windows PowerShell)
- Use `server/scripts/prod_readiness_audit.ps1` to run the checks and optionally run the re-scan + compare flow. The script will:
  1. Run typecheck + lint + builds
  2. Run migration dry-run and determinism checks
  3. Optionally call `deploy_and_rescan.ps1` (interactive) to trigger a remote audit
  4. Optionally run `run_export_and_compare.ps1` to compare before/after cohorts

Notes
- The script intentionally prompts before any live network action (audit trigger or cohort export) , you must supply a valid `API_TOKEN` with appropriate entitlements.
- Running real DB migrations requires access to the production database and should be executed via your normal deployment pipeline (CI/CD) rather than this local script.
