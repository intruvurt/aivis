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
   - consumes `audit-queue` and queue-core workers
   - required for live audit completion

3. **Fix/PR worker service** (only when ScoreFix is enabled)
   - `WORKER_ROLE=fix`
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
