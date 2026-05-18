# Post-Boot Verification Runbook

Use this runbook to validate runtime behavior after container startup.

Script:

- scripts/post-boot-verify.ps1

## What it checks

1. Health endpoints:

- GET /api/health
- GET /healthz

2. DB query path:

- GET /api/workspaces (authenticated)

3. Queue-like action:

- POST /api/cite-ledger/pipeline/run (authenticated trigger)

4. Stripe webhook sanity:

- POST /api/payment/webhook with intentionally bad signature (must be rejected)

## Required inputs

- API base URL
- JWT auth token (for DB and queue checks)
- User ID (for queue trigger payload)
- Audit run ID (UUID for queue trigger payload)

You can pass these via parameters or environment variables.

## Environment variable mode

Set these first in PowerShell:

```powershell
$env:API_BASE = 'https://api.aivis.biz'
$env:AUTH_TOKEN = '<jwt>'
$env:WORKSPACE_ID = '<workspace-id>'   # optional
$env:USER_ID = '<user-id>'
$env:AUDIT_RUN_ID = '<audit-uuid>'
$env:TARGET_URL = 'https://aivis.biz'  # optional, defaults to https://example.com
```

Run:

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File .\scripts\post-boot-verify.ps1
```

## Parameter mode

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File .\scripts\post-boot-verify.ps1 \
  -ApiBase 'https://api.aivis.biz' \
  -AuthToken '<jwt>' \
  -WorkspaceId '<workspace-id>' \
  -UserId '<user-id>' \
  -AuditRunId '<audit-uuid>' \
  -TargetUrl 'https://aivis.biz'
```

## Exit codes

- 0: all required checks passed (skips are allowed)
- 1: one or more checks failed
- 2: invalid/missing required script configuration (for example ApiBase)

## Stripe positive-path sanity (optional)

The script validates negative signature handling automatically.

For a positive signed event test, run Stripe CLI manually in another terminal:

```powershell
stripe listen --forward-to https://api.aivis.biz/api/payment/webhook
stripe trigger checkout.session.completed
```

Then verify the server logs show accepted webhook processing.
