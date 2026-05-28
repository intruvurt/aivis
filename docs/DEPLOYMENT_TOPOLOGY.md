# Deployment Topology

## Overview

AiVIS runtime supports **role-split production deployment** using `WORKER_ROLE`/`WORKER_COMPONENTS`.

## Production model (recommended)

Run separate services/containers:

1. **Web/API service**
   - `WORKER_ROLE=api`
   - serves HTTP routes (`/api/analyze`, auth, billing, status endpoints)
   - queues audit jobs

2. **Queue/Audit worker service**
   - `WORKER_ROLE=queue` (or `WORKER_ROLE=audit`)
   - `RUN_WORKERS=true`
   - `RUN_BACKGROUND_LOOPS=true`
   - `ENABLE_QUEUE=true`
   - `ENABLE_AUDIT_WORKER=true`
   - consumes `audit-queue` and queue-core workers
   - required for live audit completion

3. **Fix/PR worker service** (only when ScoreFix is enabled)
   - `WORKER_ROLE=fix`
   - `RUN_WORKERS=true`
   - runs FixWorker + PRWorker

4. **Optional automation service**
   - `WORKER_ROLE=automation`
   - scheduled/background automation loops

## Single-container fallback

`WORKER_ROLE=all` can run all roles in one container for constrained environments, but isolate queue workers in production when possible for reliability.

## Required shared env vars

All services:
- `DATABASE_URL`
- `REDIS_URL`
- `JWT_SECRET`
- provider keys required by active code paths

Web/API should fail `/api/analyze` with `audit_worker_unavailable` when queue workers are not available.

## Runtime consistency checklist (production)

Use this after every deploy to prevent role drift (for example, API/worker pods booting as `WORKER_ROLE=fix`).

1. Ensure **Web/API** service is not fix-only:
   - `WORKER_ROLE=api` (or role-equivalent HTTP mode)
2. Ensure **Queue/Audit worker** service uses queue role with queue gates enabled:
   - `WORKER_ROLE=queue`
   - `RUN_WORKERS=true`
   - `RUN_BACKGROUND_LOOPS=true`
   - `ENABLE_QUEUE=true`
   - `ENABLE_AUDIT_WORKER=true`
3. Keep **Fix worker** isolated:
   - `WORKER_ROLE=fix`
   - `RUN_WORKERS=true`
4. Temporary single-container fallback only:
   - `WORKER_ROLE=all`
   - `RUN_WORKERS=true`
   - `RUN_BACKGROUND_LOOPS=true`
   - `ENABLE_QUEUE=true`
   - `ENABLE_AUDIT_WORKER=true`

### Health validation endpoints

- `GET /api/health/workers` should report:
  - `queue_core_workers_enabled: true`
  - `redis_available: true`
  - `audit_worker: "ok"` (or equivalent healthy value)
- `GET /healthz` should report:
  - `workers.queue_workers: "active"`

If logs still contain `Queue-core workers skipped (role=fix)`, deployment/env is still inconsistent and `/api/analyze` may correctly fail-fast with `audit_worker_unavailable`.
