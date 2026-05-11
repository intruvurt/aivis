# Pre-Production Security Audit and Remediation Evidence

Date: 2026-05-10
Scope: full repository dependency audit (root, server, client)

## Commands Executed

1. npm.cmd audit --json > \_exec_logs/audit-root.json
2. npm.cmd --prefix server audit --json > \_exec_logs/audit-server.json
3. npm.cmd --prefix client audit --json > \_exec_logs/audit-client.json

Artifacts:

- \_exec_logs/audit-root.json
- \_exec_logs/audit-server.json
- \_exec_logs/audit-client.json
- \_exec_logs/audit-root-after.json
- \_exec_logs/audit-server-after.json
- \_exec_logs/audit-client-after.json

## Findings Snapshot (Before remediation)

### Root

- Total: 1
- High: 1
- Package: axios

### Server

- Total: 5
- High: 2
- Moderate: 3
- Packages: basic-ftp, fast-uri, express-rate-limit (via ip-address), hono, ip-address

### Client

- Total: 1
- High: 1
- Package: fast-uri

## Remediation Applied in this pass

### Direct dependency upgrades

- Root axios: ^1.13.5 -> ^1.15.2
- Server axios: ^1.13.5 -> ^1.15.2
- Server express-rate-limit: ^8.3.1 -> ^8.6.0
- Client axios: ^1.13.5 -> ^1.15.2

### Transitive overrides added

- Root overrides: fast-uri ^3.1.2
- Server overrides: basic-ftp ^5.4.0, fast-uri ^3.1.2, hono ^4.12.18, ip-address ^10.1.1
- Client overrides: fast-uri ^3.1.2

## Validation Notes

- Type diagnostics for changed files reported no editor-level errors.
- Server typecheck command completed successfully.
- Frontend build command completed successfully during validation pass.

## Findings Snapshot (After remediation attempt)

### Root

- Total: 1
- High: 1
- Remaining package keys: axios

### Server

- Total: 6
- High: 3
- Moderate: 3
- Remaining package keys: basic-ftp, express-rate-limit, fast-uri, get-uri, hono, ip-address

### Client

- Total: 1
- High: 1
- Remaining package keys: fast-uri

## Delta Summary

- No net vulnerability reduction is reflected yet in npm audit output.
- Most likely cause: updated version constraints/overrides are in package manifests, but lockfile resolution has not been refreshed in this pass.
- Root also has no package-lock.json, which makes reproducible root-level npm audit remediation verification less reliable.

## Follow-up required

1. Run npm install/ci in root, server, and client to refresh lockfiles and apply overrides.
2. Re-run the three audit commands and compare counts to this baseline.
3. If any findings remain, pin exact patched transitive versions or replace upstream packages.
4. Gate release on zero high/critical findings unless exception documented with compensating controls.
