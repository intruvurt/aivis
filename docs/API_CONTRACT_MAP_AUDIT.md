# API Contract Map Audit (Client -> Server)

## Scope
Audit creation, scan status/timeline, report generation/export/share, score history, TAM assistant, GitHub/ScoreFix.

## Contract Map

| Client call | Server route | Auth | Success shape | Error shape |
|---|---|---|---|---|
| `POST /api/analyze` (AnalyzePage, Reports rerun) | `POST /api/analyze` | Required (`authRequired`) | analysis payload with `scan_id`, scoring, evidence fields | `{ error: string }`, validation/tier errors |
| `GET /api/analyze/timeline/:scanId` | `GET /api/analyze/timeline/:scanId` | Required | timeline events array | `{ error: string }` |
| `GET /api/analyze/timeline/:scanId/stream` | `GET /api/analyze/timeline/:scanId/stream` | Required | SSE stream events | connection close + server error event |
| `GET /api/audits?limit=` | `GET /api/audits` | Required | `{ audits: [...] }` or list payload | `{ error: string }` |
| `GET /api/audits/:id` | `GET /api/audits/:id` | Required | single audit object | `{ error: string }` / 404 |
| `GET /api/analytics` | `GET /api/analytics` | Required | analytics summary + trends | `{ error: string }` |
| `GET /api/users/me/score-history` | `GET /api/users/me/score-history` | Required | score history list | `{ error: string }` |
| `POST /api/audits/share-link` | `POST /api/audits/share-link` | Required | `{ token, slug, share_path, expires_at, share_message }` | `{ error: string, code?: string }` |
| `POST /api/public/audits/share-link` | `POST /api/public/audits/share-link` | Public (guarded constraints) | public share payload | `{ error: string }` |
| `POST /api/audits/share-events` | `POST /api/audits/share-events` | Optional/public context | `{ success: true }` | `{ success: false, error: string }` |
| `GET /api/audits/:id/export` | `GET /api/audits/:id/export` | Required | file/download | `{ error: string }` |
| `POST /api/audits/:id/export-jobs` | `POST /api/audits/:id/export-jobs` | Required | async export job data | `{ error: string }` |
| `POST /api/assistant/*` (TAM assistant surfaces) | `app.use('/api/assistant', ...)` | Required + feature gate | assistant output JSON | `{ error: string }` |
| `POST /api/scorefix/*` | `app.use('/api/scorefix', ...)` | Required + tier/credits | remediation run/job payload | `{ error: string }` |
| `POST /api/github-app/webhook` | `POST /api/github-app/webhook` | Webhook signature/service auth | webhook accepted payload | `{ error: string }` |

## Privacy/Share Route Verification

- Public report routes currently resolve through:
  - `/reports/public/:shareId`
  - `/report/public/:shareId`
  - `/entity/:entitySlug/audit/:shareId`
  - `/s/:mode/:shareId`
  - `/audits/:shareId/*`
- Short `/r/:code` is reserved for referral redirect, **not** public report rendering.
- Client route helper was updated to map `publicReport(slug)` to `/reports/public/:slug`.

## Score History / TAM Assistant Route Verification

- Score history route helper: `/app/analytics`
- TAM assistant route helper: `/app/agent-crew`
- Both are app-shell protected routes and require authenticated access.

## Acceptance grep checks evidence

Run commands:

- `grep -R "TIER_LIMITS" client src app pages components || true`
- `grep -R "from .*server.*limit" client src app pages components || true`
- `grep -R "tam-agent\|agent-crew\|score-history\|/reports/public\|/r/:" client/src/App.tsx client/src/lib/routes.ts client/src -n`

