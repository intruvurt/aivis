# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working in this repository.

## Commands

```bash
# Development
npm run dev              # all: client (Vite :3001) + server (Express :3000) + workers
npm --prefix client run dev
npm --prefix server run dev

# Build
npm run build            # builds all workspaces
npm --prefix client run build   # Vite → dist/
npm --prefix server run build   # tsc → server/dist/

# Type check (ALWAYS run both before pushing)
npm --prefix client run typecheck
npm --prefix server run typecheck

# Tests
npm --prefix server run test           # vitest (all)
npm --prefix server run test -- <file> # single file

# Prerender (CF Pages)
npm --prefix client run prerender      # generates static HTML for all routes

# Workers
npm --prefix server run worker:audit   # audit queue worker
npm --prefix server run worker:agency  # agency automation worker
```

## Architecture

**Monorepo**: `npm` workspaces — `client/`, `server/`, `shared/`, `workers/`.  
**Shared types**: `shared/types.ts` is the single source of truth for all interfaces. Import as `@shared/types.js` from server, `@shared/types` from client.

### Deployment
- **API**: Express 5 on Railway — `api.aivis.biz`  
- **Client**: Vite + prerender on Cloudflare Pages — `aivis.biz` (apex)  
- Static headers from `client/public/_headers`, not Express  
- Service worker version in `client/public/sw.js` → must bump `SW_VERSION` on any sw.js or stale-deploy change; current: `aivis-sw-v16`  
- Railway binds on `PORT` env var; health probes at `/health`, `/ready`, `/live`

### Auth & Tiers
- `req.user.tier` reads are **safe** — `authRequired` middleware resolves subscription-verified canonical tier  
- Canonical tiers: `observer → starter → alignment → signal → agency → scorefix`  
- All tier enforcement goes through `server/src/services/policyKernel.ts` (pure functions, no DB/Express imports)  
- `TIER_LIMITS` in `shared/types.ts` is the authoritative source for tier entitlements  
- Feature gates: `server/src/middleware/featureGate.ts` (middleware); `policyKernel.ts` (pure decisions)  
- Allowlist bypass: `ELEVATED_TIER_ALLOWLIST_EMAILS` env var (comma-separated)

### Tenant Isolation
- **App-level WHERE clauses** — NOT Postgres RLS. RLS policies are `USING(true)` no-ops. Never enable real RLS.

### Database
- PostgreSQL via `server/src/services/postgresql.ts` — single pool, Railway internal network  
- Schema is inline DDL + hash-versioned incremental patches (no `.sql` migration runner)  
- Cite Ledger is append-only; never mutate after write

### Scoring & AI
- **No drift**: registry/AI learning must never mutate the deterministic score  
- **No Haiku** as audit/citation model — use Sonnet 4.5+ (configured in `server/src/services/aiProviders.ts`)  
- OpenRouter key aliased once in `bootstrapEnv.ts` — don't re-patch per-site  
- Real LLM probing is double-gated: `AUDIT_AUTO_CITATION_TEST=true` env + tier check

### Key Server Services
- `answerPresenceService.ts` — disambiguation pipeline, entity profiling, query generation, presence testing  
- `policyKernel.ts` — pure policy layer: `canScan`, `canConsumeAiTokens`, `canVerifyCitationAtLevel`  
- `usageGate.ts` — Express middleware wrapping policyKernel  
- `citationVerification.controller.ts` — `/api/citations/verify` and `/verify-batch`  
- `postgresql.ts` — DB pool; `getUserAiTokensUsedToday` is in `usageGate.ts` with isolated try/catch (fail-open)

### Key Client Components
- `EvidenceFirstReportCard.tsx` — primary audit result card; renders category grades, AVS confidence breakdown, recommendations cross-linked to evidence  
- `ScanResultScreen.tsx` — the main scan result UI  
- `AuditResultPage.tsx` — `/result/:auditId` authenticated route  
- Auth state: `client/src/stores/authStore.ts`

### Brand Rules
- Never bare "AiVIS" — always `AiVIS.biz`, `AiVIS Cite Ledger`, or `AVCL`
- All metrics must be dynamic and tenant-scoped — no mock/demo data in production UI

### Environment
- `PRICING_URL` env var → falls back to `https://aivis.biz/pricing` everywhere  
- `ANSWER_PRESENCE_CONCURRENCY` — controls fetch parallelism in answerPresenceService  
- Web Bot Auth: Ed25519 private key is local-only (gitignored); JWKS published at apex
