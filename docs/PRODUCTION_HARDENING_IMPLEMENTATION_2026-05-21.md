# Production Hardening Implementation (2026-05-21)

## AI fallback behavior

- `/api/analyze` now redacts provider failure details before returning any failure metadata to clients.
- Client-facing `provider_failures` now include only `stage:provider:model` and never raw error text.
- Internal failure details remain available through structured async runtime logs and Sentry tags.

### Contract guarantees

- AI provider failures in analyze pipeline are captured with route/request/workspace/user/provider/model context.
- Provider-side errors continue through deterministic fallback without leaking internal diagnostics in API responses.

## Route protection matrix

Global API guard is now mounted at server entrypoint:

- `app.use("/api", enforceApiProtection)`

Protection rules:

- Default IP limiter for all `/api/*` routes
- Strict limiter for high-risk routes (`/api/analyze`, payment, auth, queue, scan)
- Explicit allowlist only for safe public API routes (health/pricing/feed/openapi/webhooks/auth bootstrap endpoints)
- Mutating non-allowlisted API routes require an auth signal
- Abuse attempts are logged via `logAbusePattern`

Test coverage:

- `src/tests/apiProtection.test.ts`
- `src/tests/routeProtectionMatrix.test.ts`

## Worker and DLQ observability

Queue observability now captures:

- job lifecycle counters: started/completed/failed/retried/deadLettered
- per-job context in logs: `workspaceId`, `auditId`, `domain`
- retry storm detection (`queue.retry.storm_detected`)
- queue depth snapshots (`waiting`, `active`, `delayed`, `failed`, `completed`)

Worker queue health endpoint:

- `GET /api/workers/queues/health`
- Returns:
  - per-worker queue lifecycle snapshot
  - per-queue depth snapshot
  - retry storm queue list
  - frontier queue stats

Dashboard metric names:

- `queue.job.start`
- `queue.job.completed`
- `queue.job.failed`
- `queue.retry.storm_detected`

## Environment config validation

No schema contract changes were introduced in this patch set.
Existing env drift and startup gate controls remain active and should be used with CI checks.

## Deployment smoke tests

No deploy script behavior changed in this patch set.
Existing smoke scripts remain the source of truth:

- `npm run smoke:prod`
- `npm run smoke:features`
- `npm run smoke:analyze`
- `npm run smoke:wiring:static`
