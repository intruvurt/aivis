# AiVIS Cite Ledger — Workspace Manifests & Railway Deployment Context

**Generated:** 2026-09-12  
**Repository Head:** `86ae918f` (query-context audit + query-ledger linkage work)  
**Node Engine:** 22.22.3 | **npm:** ≥10.9.0 <12  
**Build Status:** Phase 0 baseline (typecheck ✅ | build ❌ | 9 missing exports from @aivis/shared-types)

---

## 1. Monorepo Architecture

### 1.1 Workspace Structure

```
c:\dev\aivis.git\aivis (root)
├── package.json                       (root workspace + turbo config)
├── turbo.json                         (task graph orchestration)
├── Dockerfile                         (multi-stage builder → runtime)
├── railway.toml                       (Railway Config-as-Code v1: legacy, deprecated)
├── .dockerignore                      (build exclusions)
├── .env.example                       (template variables)
├── .npmrc                             (missing — not in repo)
│
├── client/                            (Vite React 19 SPA)
│   ├── package.json                   (aivis-cite-ledger frontend)
│   ├── src/                           (React components, routes, seo)
│   ├── vite.config.ts                 (build + prerender config)
│   ├── tsconfig.json                  (frontend TypeScript)
│   └── dist/                          (built SPA + 550 prerendered routes)
│
├── server/                            (Express 5 + TypeScript)
│   ├── package.json                   (aivis-server: 1.0.0)
│   ├── src/
│   │   ├── server.ts                  (Express app entry)
│   │   ├── controllers/               (route handlers)
│   │   ├── routes/                    (route definitions)
│   │   ├── services/                  (business logic)
│   │   ├── workers/                   (BullMQ job handlers)
│   │   ├── db/                        (PostgreSQL + migrations)
│   │   └── middleware/                (auth, validation, security)
│   ├── startup/
│   │   └── entry.mjs                  (bootstrap: server/queue-worker/automation-worker roles)
│   ├── dist/                          (compiled output)
│   ├── tsconfig.json                  (noEmit: typecheck only)
│   ├── tsconfig.build.json            (emit: build with tsc-alias)
│   └── tsconfig.tests.json            (vitest config)
│
├── shared/                            (@aivis/shared-types: canonical types)
│   ├── package.json                   (workspace package)
│   ├── src/
│   │   ├── index.ts                   (main export)
│   │   ├── server-index.ts            (server-only exports)
│   │   ├── billing.ts                 (⚠️ MISSING: 8/9 exports)
│   │   ├── types/                     (audit, evidence, scoring, etc.)
│   │   └── ...
│   ├── dist/                          (compiled + .d.ts)
│   └── scripts/build.cjs              (custom build script)
│
├── workers/                           (Cloudflare + Node.js workers)
│   ├── scan-worker/                   (page crawler, HTML extraction)
│   ├── entity-worker/                 (NER, entity deduplication)
│   ├── gap-worker/                    (citation gap detection)
│   ├── page-worker/                   (page analysis)
│   ├── publish-worker/                (result publication)
│   ├── feedback-loop-worker/          (user feedback processing)
│   ├── browser-worker/                (Playwright automation)
│   ├── cors-shield-worker/            (Cloudflare CORS proxy)
│   └── visibility-worker/             (Cloudflare Workers: Edge)
│
├── tools/                             (build & validation scripts)
│   ├── build-workers.cjs              (esbuild worker bundles)
│   ├── build-step-runner.mjs          (orchestrate build phases)
│   ├── check-shared-runtime-contract.mjs   (export validation)
│   ├── check-shared-consumer-contract.mjs  (import validation)
│   ├── check-shared-declaration-vs-runtime.mjs
│   ├── verify-deployment.mjs          (end-to-end health checks)
│   ├── production-verify.mjs          (production smoke tests)
│   └── ...
│
├── ops/                               (operations & deployment)
│   └── docker/
│       └── Dockerfile                 (same as root)
│
└── .github/
    ├── instructions/                  (codebase rules)
    │   ├── dataset-visibility-contract.instructions.md
    │   └── schema-consistency-home-content.instructions.md
    └── ...
```

### 1.2 Workspace Package Definitions

**Root Workspace** (`package.json`):

```json
{
  "name": "aivis-cite-ledger",
  "private": true,
  "type": "module",
  "workspaces": ["client", "server", "shared", "workers/*"],
  "engines": {
    "node": "22.22.3",
    "npm": ">=10.9.0 <12"
  },
  "scripts": {
    "dev": "concurrently \"npm run dev -w server\" \"npm run dev -w client\"",
    "build": "npm run check:avs-v3-terminology && npm run build:shared && npm run verify:shared-contract && npm run build:workers && npm run build:client && npm run build:server && node ./tools/copy-public-assets.mjs",
    "start": "node server/startup/entry.mjs",
    "verify:production": "node tools/production-verify.mjs",
    "verify:deployment": "node tools/verify-deployment.mjs",
    "verify:deployment:prod": "AIVIS_API_URL=https://api.aivis.biz node tools/verify-deployment.mjs"
  }
}
```

**Server Package** (`server/package.json`):

```json
{
  "name": "aivis-server",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "main": "dist/server.js",
  "engines": {
    "node": "22.22.3",
    "npm": ">=10"
  },
  "scripts": {
    "dev": "tsx watch src/server.ts",
    "build": "rimraf dist && tsc -p tsconfig.build.json && tsc-alias -p tsconfig.build.json",
    "start": "node ./startup/entry.mjs",
    "start:web": "node ./startup/entry.mjs",
    "start:queue": "node ./startup/entry.mjs dist/workers/queueEntry.js",
    "start:automation": "node ./startup/entry.mjs dist/workers/automationEntry.js",
    "typecheck": "tsc --noEmit -p tsconfig.json",
    "typecheck:prod": "npm run check:esm && npm --prefix ../shared run build && npm run check:shared-contract && npm run typecheck"
  },
  "dependencies": {
    "express": "^5.2.1",
    "pg": "^8.18.0",
    "ioredis": "^5.9.3",
    "bullmq": "^5.76.1",
    "playwright": "^1.60.0",
    "@modelcontextprotocol/sdk": "^1.24.3",
    "@x402/express": "^2.2.0",
    "openai": "^6.42.0",
    "@anthropic-ai/sdk": "^0.102.0",
    "@google/genai": "^1.36.0",
    "@langchain/langgraph": "^1.3.4"
  }
}
```

**Shared Types Package** (`shared/package.json`):

```json
{
  "name": "@aivis/shared-types",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "node ./scripts/build.cjs",
    "clean": "node -e \"const fs=require('fs');const p='./dist';if(fs.existsSync(p))fs.rmSync(p,{recursive:true,force:true});console.log('[shared] dist cleaned');\""
  },
  "exports": {
    ".": {
      "node": "./dist/index.js",
      "import": "./dist/index.js",
      "types": "./dist/index.d.ts"
    },
    "./server": {
      "node": "./dist/server-index.js",
      "import": "./dist/server-index.js",
      "types": "./dist/server-index.d.ts"
    },
    "./billing": {
      "node": "./dist/billing.js",
      "import": "./dist/billing.js",
      "types": "./dist/billing.d.ts"
    },
    "./plans": {
      "node": "./dist/plans.js",
      "import": "./dist/plans.js",
      "types": "./dist/plans.d.ts"
    },
    "./tiers": {
      "node": "./dist/tiers.js",
      "import": "./dist/tiers.js",
      "types": "./dist/tiers.d.ts"
    },
    "./audit": {
      "node": "./dist/audit.js",
      "import": "./dist/audit.js",
      "types": "./dist/types/audit.d.ts"
    },
    "./evidence": {
      "node": "./dist/evidence.js",
      "import": "./dist/evidence.js",
      "types": "./dist/types/evidence.d.ts"
    },
    "./scoring": {
      "node": "./dist/scoring.js",
      "import": "./dist/scoring.js",
      "types": "./dist/types/scoring.d.ts"
    }
  }
}
```

**Client Package** (`client/package.json` — excerpt):

```json
{
  "name": "aivis-cite-ledger",
  "private": true,
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "node ../tools/build-step-runner.mjs ...",
    "build:prerender": "node ./scripts/validate-prerender-routes.mjs && node ../tools/build-step-runner.mjs prerender.routes \"node ./scripts/prerender-routes.mjs\"",
    "test:prerender-quality": "vitest run src/seo/prerenderQuality.test.ts",
    "test:e2e:smoke": "cypress run --spec cypress/e2e/production-smoke.cy.ts",
    "typecheck": "tsc --noEmit -p tsconfig.json"
  },
  "dependencies": {
    "react": "^19.2.3",
    "react-router-dom": "^7.13.0",
    "vite": "^5.x.x"
  }
}
```

**Worker Packages** (e.g., `workers/scan-worker/package.json`):

```json
{
  "name": "scan-worker",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "tsx index.ts",
    "start": "tsx index.ts",
    "build": "esbuild index.ts --bundle --platform=node --format=esm --packages=external --outfile=dist/index.js",
    "typecheck": "tsc --noEmit -p tsconfig.json"
  },
  "dependencies": {
    "ioredis": "^5.3.2"
  }
}
```

---

## 2. Build & Deployment Configuration

### 2.1 Docker Configuration

**Dockerfile** (multi-stage):

```dockerfile
FROM node:22.22.3-alpine AS builder
WORKDIR /app
COPY package*.json ./
COPY .npmrc ./
COPY server/package*.json ./server/
COPY shared/package*.json ./shared/
RUN npm ci
COPY server ./server
COPY shared ./shared
RUN npm --workspace server run build
RUN npm prune --omit=dev

FROM node:22.22.3-alpine AS runtime
WORKDIR /app
RUN apk add --no-cache curl
ENV NODE_ENV=production
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/.npmrc ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/server/package.json ./server/package.json
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/shared/package.json ./shared/package.json
COPY --from=builder /app/shared/dist ./shared/dist

USER node
EXPOSE 3000

HEALTHCHECK \
  --interval=30s \
  --timeout=10s \
  --start-period=300s \
  --retries=3 \
  CMD curl --fail --silent --show-error http://localhost:${HTTP_PORT:-${PORT:-3000}}/api/live || exit 1

WORKDIR /app/server
CMD ["node", "dist/server.js"]
```

**Build Flow:**

1. Builder stage: `npm ci` → `npm run build` (server) → `npm prune --omit=dev`
2. Runtime stage: copy dist + node_modules, run as `node` user
3. Healthcheck: `GET /api/live` (Railway standard)

### 2.2 .dockerignore

```
.git
.github
node_modules
client/node_modules
server/node_modules
coverage
.env
.env.local
.env.*.local
dist
**/dist
.cache
app/
```

### 2.3 Turbo Configuration

**turbo.json**:

```json
{
  "$schema": "https://turbo.build/schema.json",
  "tasks": {
    "build": {
      "dependsOn": ["^build"],
      "outputs": ["dist/**"]
    },
    "dev": {
      "cache": false,
      "persistent": true
    },
    "lint": {
      "cache": false
    },
    "typecheck": {
      "dependsOn": ["^build"]
    },
    "test": {
      "dependsOn": ["^build"]
    }
  },
  "globalDependencies": [".env*"],
  "globalEnv": ["NODE_ENV"]
}
```

**Task Execution Order (via `npm run build`):**

1. `build:shared` (canonical types + exports)
2. `verify:shared-contract` (check-shared-runtime-contract.mjs + check-shared-consumer-contract.mjs)
3. `build:workers` (esbuild bundles)
4. `build:client` (Vite prerender 550 routes)
5. `build:server` (tsc → tsc-alias)
6. `copy-public-assets.mjs` (finalize dist/)

---

## 3. Railway Configuration (Legacy Config-as-Code v1)

### 3.1 railway.toml

**Status:** Deprecated multi-service Config-as-Code (v1); requires migration to `.railway/railway.ts` (IaC v2).

**Current Setup:**

```toml
[build]
builder = "DOCKERFILE"
dockerfilePath = "/ops/docker/Dockerfile"
buildCommand = "npm run build:shared && npm run build:client && npm run build:server && npm run build:workers"
[build.args]
INSTALL_PLAYWRIGHT = "false"

# === WEB SERVICE ===
[services.web]
startCommand = "node server/startup/entry.mjs"
healthcheckPath = "/api/health"
numReplicas = 1
sleepApplication = false

[services.web.variables]
WORKER_ROLE = "api"
RUN_WORKERS = "false"
RUN_BACKGROUND_LOOPS = "false"
ENABLE_QUEUE = "false"
ENABLE_MCP = "true"
ENABLE_X402 = "false"  # Disabled until facilitator alignment verified
X402_ENABLED = "false"
X402_FACILITATOR_URL = "https://api.cdp.coinbase.com/platform/v2/x402"
X402_SCHEME = "exact"
AIVIS_X402_NETWORK = "eip155:84532"  # Base Sepolia testnet
X402_ASSET = "USDC"

# === QUEUE-WORKER SERVICE ===
[services.queue-worker]
startCommand = "node server/startup/entry.mjs dist/workers/queueEntry.js"
numReplicas = 1
sleepApplication = false

[services.queue-worker.variables]
WORKER_ROLE = "queue"
RUN_WORKERS = "true"
RUN_BACKGROUND_LOOPS = "true"
ENABLE_QUEUE = "true"
ENABLE_AUDIT_WORKER = "true"
ENABLE_MCP = "true"
ENABLE_X402 = "true"
QUEUE_CONCURRENCY = "5"
JOB_TIMEOUT_MS = "120000"
MAX_PAGES_PER_JOB = "500"

# === AUTOMATION-WORKER SERVICE ===
[services.automation-worker]
startCommand = "node server/startup/entry.mjs dist/workers/automationEntry.js"
numReplicas = 3

[services.automation-worker.variables]
WORKER_ROLE = "automation"
RUN_BACKGROUND_LOOPS = "true"
ENABLE_MCP = "false"
ENABLE_X402 = "false"
```

### 3.2 Three-Service Architecture

| Service             | Role             | Start Command                                                   | Env                      | Replicas | Purpose                                         |
| ------------------- | ---------------- | --------------------------------------------------------------- | ------------------------ | -------- | ----------------------------------------------- |
| `web`               | HTTP API + MCP   | `node server/startup/entry.mjs`                                 | `WORKER_ROLE=api`        | 1        | User requests, x402 verification, MCP discovery |
| `queue-worker`      | Job Processor    | `node server/startup/entry.mjs dist/workers/queueEntry.js`      | `WORKER_ROLE=queue`      | 1        | BullMQ audit/citation/entity jobs               |
| `automation-worker` | Background Loops | `node server/startup/entry.mjs dist/workers/automationEntry.js` | `WORKER_ROLE=automation` | 3        | Rescan, autopilot, scheduler, self-healing      |

### 3.3 Environment Variables (Shared)

**Shared Across All Services:**

- `DATABASE_URL` (Postgres connection)
- `REDIS_URL` (BullMQ queue + cache)
- `JWT_SECRET` (session signing)

**Web Service Only:**

- `STRIPE_SECRET_KEY` (billing)
- `AIVIS_WALLET` (x402 wallet)
- `AIVIS_X402_SIGNING_KEY` (x402 signing)

**Not Passed to Workers:**

- Payment keys, x402 credentials

---

## 4. TypeScript Configuration

### 4.1 Server TypeScript Configs

**tsconfig.json** (typecheck, no emit):

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "lib": ["ES2022"],
    "declaration": false,
    "emitDecoratorMetadata": false,
    "skipLibCheck": true,
    "noEmit": true,
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "esModuleInterop": true,
    "allowSyntheticDefaultImports": true
  },
  "include": ["src/**/*.ts"]
}
```

**tsconfig.build.json** (emit + path alias):

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true,
    "noEmit": false,
    "outDir": "./dist",
    "baseUrl": "./",
    "paths": {
      "@/*": ["src/*"],
      "@server/*": ["src/*"]
    }
  },
  "include": ["src/**/*.ts"],
  "exclude": ["src/**/*.test.ts", "src/**/*.spec.ts"]
}
```

**Build Process:**

```bash
rimraf dist && tsc -p tsconfig.build.json && tsc-alias -p tsconfig.build.json
```

### 4.2 Current Build Status (Phase 0)

**Passing:**

- ✅ `npm run typecheck` (tsc --noEmit): **EXIT 0**
- ✅ `npm run build:shared`
- ✅ `npm run build:client` (550 prerendered routes)

**Failing:**

- ❌ `npm run build:server`: **EXIT 1** — 9 missing exports from @aivis/shared-types

**9 Missing Exports:**

1. `CANONICAL_BILLING_PLANS` (stripeConfig.ts, paymentController.ts)
2. `canonicalizeBillingTier` (paymentController.ts, entitlements.ts)
3. `getRequiredPlanForBillingFeature` (billingEntitlementGate.ts, entitlements.ts)
4. `BillingFeatureKey` (multiple)
5. `BillingInterval` (paymentController.ts)
6. `BillingFeatures` (paymentController.ts, entitlements.ts)
7. `PlanKey` (entitlements)
8. `CanonicalIntent` (intentCompatMapper.ts, queryGenerator.ts)
9. `resolveIntent`, `LEGACY_INTENT_MAP` (same)

---

## 5. Startup Entry Point

**server/startup/entry.mjs** (bootstrap orchestrator):

```javascript
// Determines runtime role from WORKER_ROLE env var:
// - "api" → Express HTTP server
// - "queue" → BullMQ job processor
// - "automation" → Background task loops

// Loads:
// - Environment variables (.env)
// - Database connection (PostgreSQL)
// - Redis queues (ioredis)
// - MCP server (if ENABLE_MCP)
// - x402 payment gateway (if ENABLE_X402)

// Starts appropriate worker entry point
```

---

## 6. Development Commands

### 6.1 Local Development

```bash
# Install dependencies across all workspaces
npm.cmd install:all

# Run in development mode (concurrent server + client)
npm.cmd run dev

# Build all packages
npm.cmd run build

# Run typecheck only
npm.cmd run typecheck

# Run tests
npm.cmd run test

# Production simulation (local verification)
npm.cmd run verify:production

# Deployment validation (smoke test)
npm.cmd run verify:deployment
npm.cmd run verify:deployment:prod  # with https://api.aivis.biz
```

### 6.2 Docker Local Build (Optional)

```bash
# Build Docker image
docker build -f Dockerfile -t aivis:latest .

# Run locally (requires DATABASE_URL, REDIS_URL, etc.)
docker run \
  -e DATABASE_URL="postgresql://..." \
  -e REDIS_URL="redis://..." \
  -e JWT_SECRET="..." \
  -e WORKER_ROLE=api \
  -p 3000:3000 \
  aivis:latest
```

---

## 7. Production Deployment (Railway)

### 7.1 Pre-Deployment Checklist

1. **Phase 0 Build Gate:**
   - ✅ `npm run typecheck` (exit 0)
   - ✅ `npm run build` (exit 0, all packages)
   - ✅ `npm run test` (exit 0, all tests)
   - ✅ `npm run lint` (exit 0, no errors)

2. **Railway Configuration:**
   - Update `railway.toml` → `AIVIS_WALLET`, `AIVIS_X402_SIGNING_KEY` in dashboard
   - Verify PostgreSQL connection string in `DATABASE_URL`
   - Verify Redis connection string in `REDIS_URL`
   - Confirm `STRIPE_SECRET_KEY` set (web service)

3. **Secrets (Railway Variables):**
   - `JWT_SECRET` (shared across all services)
   - `DATABASE_URL` (Postgres connection string)
   - `REDIS_URL` (Redis connection string)
   - `STRIPE_SECRET_KEY` (web service only)
   - `AIVIS_WALLET` (web service only, x402)
   - `AIVIS_X402_SIGNING_KEY` (web service only, x402)

4. **Healthcheck:**
   - `GET /api/health` should return 200 OK

### 7.2 Deploy Flow

```bash
# Railway UI or CLI:
railway up
# OR
railway deploy --service web
railway deploy --service queue-worker
railway deploy --service automation-worker
```

### 7.3 Production Verification

```bash
npm.cmd run verify:deployment:prod
```

---

## 8. Key Directories & Responsibilities

| Directory               | Owner        | Responsibility                         |
| ----------------------- | ------------ | -------------------------------------- |
| `client/`               | Frontend     | React SPA, routes, SEO, prerendering   |
| `server/`               | Backend      | Express API, business logic, DB        |
| `shared/`               | Both         | Canonical types, tiers, contracts      |
| `workers/`              | Infra        | Cloudflare + Node.js task workers      |
| `tools/`                | DevOps       | Build orchestration, validation, tests |
| `ops/`                  | DevOps       | Docker, deployment configs             |
| `.github/instructions/` | Architecture | Codebase rules, contracts              |

---

## 9. Known Issues & Next Steps (Phase 0 Acceptance)

### 9.1 Current Blockers

1. **9 Missing Exports:** @aivis/shared-types export failures prevent build
2. **Typecheck vs Build Mismatch:** Different TSConfig results (typecheck ✅ | build ❌)
3. **Worker Stream Bridge:** Server never emits to `aivis_stream` (workers listen to empty stream)

### 9.2 Phase 0 Acceptance Criteria

- [ ] Fix 9 missing exports from @aivis/shared-types
- [ ] `npm run build` exits 0 (all packages)
- [ ] `npm run typecheck` exits 0
- [ ] `npm run test` exits 0 (no failures)
- [ ] `npm run lint` exits 0 (no errors)
- [ ] Application starts: `node server/startup/entry.mjs` (no crashes)
- [ ] Healthcheck passes: `GET http://localhost:3000/api/health`
- [ ] All three service roles work (web, queue-worker, automation-worker)

### 9.3 Railway Migration Path

**Current:** Legacy v1 Config-as-Code (`railway.toml`)  
**Future:** IaC v2 (`.railway/railway.ts` using Pulumi/IaC SDK)

**When moving to IaC v2:**

- Define services in code (type-safe)
- Version control infrastructure
- CI/CD integration for automatic deployments
- Multi-region support

---

## 10. Worker Packages (Cloudflare + Node.js)

| Worker               | Type       | Purpose                 | Entry                          |
| -------------------- | ---------- | ----------------------- | ------------------------------ |
| scan-worker          | Node.js    | URL crawl, HTML extract | src/workers/scanWorker.ts      |
| entity-worker        | Node.js    | NER, entity dedup       | src/workers/entityWorker.ts    |
| gap-worker           | Node.js    | Citation gap detection  | src/workers/gapWorker.ts       |
| page-worker          | Node.js    | Page analysis           | src/workers/pageWorker.ts      |
| publish-worker       | Node.js    | Result distribution     | src/workers/publishWorker.ts   |
| feedback-loop-worker | Node.js    | Feedback processing     | src/workers/feedbackWorker.ts  |
| browser-worker       | Node.js    | Playwright automation   | src/workers/browserWorker.ts   |
| cors-shield-worker   | Cloudflare | CORS proxy              | Not in repo                    |
| visibility-worker    | Cloudflare | Edge compute            | src/workers/visibility-worker/ |

All Node.js workers bundle via esbuild and run in server worker role.

---

## 11. Git & Monorepo Context

**HEAD:** `86ae918f`  
**Branch:** Main (Phase 0 audit in progress)  
**Last Commit:** Query-context audit + export error capture  
**Working Tree:** Clean (no uncommitted changes to source)

**Key Files Modified (Recent):**

- `server/src/routes/queryScanRoutes.ts` (query context normalization)
- `server/src/controllers/intelligenceAnalyzeController.ts` (context forwarding)
- `server/src/services/auditPersistenceService.ts` (JSONB serialization)
- `shared/src/billing.ts` (⚠️ missing exports)

---

## Summary: Ready for Railway Deployment Planning

This workspace is a **three-tier Node.js + PostgreSQL + Redis monorepo** with:

1. **Frontend:** Vite React SPA (550 prerendered routes)
2. **Backend:** Express 5 server (HTTP API + MCP + x402)
3. **Workers:** BullMQ job queue + automation loops
4. **Shared Types:** Canonical @aivis/shared-types (billing, audit, evidence, tiers)

**Deployment Model:** Three Railway services (web, queue-worker, automation-worker) sharing one Docker image, differentiated by `WORKER_ROLE` environment variable.

**Build Status:** Phase 0 baseline requires fixing 9 shared-types exports before any implementation proceeds.

**Next Action:** Map & trace each missing export, verify scheduler integrity, then execute minimal correct fixes to restore `npm run build` exit 0.
