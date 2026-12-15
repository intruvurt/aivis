# PWA Readiness Audit

Static analysis of `client/public/sw.js` (`aivis-sw-v25`), `client/public/manifest.webmanifest`,
`client/src/lib/pwa/registerServiceWorker.ts` and `client/src/stores/*`. **No browser was run**: install,
update and offline scenarios are UNVERIFIED.

## Manifest

| Item | Value | Assessment |
|---|---|---|
| `id`, `start_url`, `scope` | `/` | OK |
| `display` | `standalone` with `display_override` | OK |
| Icons | 48–512 `any` + 192/512 `maskable` | OK (files present under `public/pwa-icons/`) |
| Theme / background | `#0891b2` / `#000000` | OK |
| `orientation` | `portrait-primary` | Locks tablets and desktops installed as apps to portrait (P3) |
| Shortcuts | `/scan`, `/methodology` | OK |

## Service worker

| Requirement | Finding |
|---|---|
| Never cache auth tokens / private API responses | **Met.** `/api/*` and `api.aivis.biz` bypass the SW; non-GET bypassed; only same-origin script/style/image/font/manifest are runtime-cached |
| Never cache HTML shell at runtime | Met (documented reason: stale chunk hashes) |
| Update lifecycle | `skipWaiting()` + `clients.claim()` + auto `SKIP_WAITING` + reload on `controllerchange`. Users are not trapped on old versions. Version string duplicated in `sw.js` and `registerServiceWorker.ts` (must be bumped together, P3) |
| Cache versioning / cleanup | Old `aivis-sw-vN-*` caches deleted on activate. OK |
| Precached `index.html` | Precached at install. On **any** non-OK or redirected navigation response the SW serves this install-time shell, even when online. After a deploy, that shell references dead chunk hashes → "Failed to fetch dynamically imported module". Combined with Cloudflare 308s seen earlier, this is a plausible blank-page path (P2) |
| Offline | `offline.html` precached; offline gives the shell or an offline page. No offline audit execution is offered (good, honest) |
| Crawler exclusion | SW not registered for bot user agents (OK) |

## Session and multi-account

| Scenario | Finding |
|---|---|
| Token storage | JWT in `localStorage` (`aivis_auth_session_token`). Any XSS can read it (P2; prefer httpOnly cookie, which `/api/auth/refresh` already partly uses) |
| Logout | Clears token and removes `aivis-analysis` from storage, but **does not reset the in-memory `useAnalysisStore` or `aivis-workspace` store**. The zustand `persist` middleware rewrites `aivis-analysis` on the next state change, and a second account signing in in the same tab can see the previous user's last report until reload (P2, suspected, needs browser confirmation) |
| Expired session | refresh with 401 back-off logic present; not exercised |
| Deep-linked shared report | fixed in PR #288 (public route list); not re-tested |

## Required scenarios

| # | Scenario | Result |
|---|---|---|
| 1 | First-time install | UNVERIFIED (no browser) |
| 2 | Returning authenticated user | UNVERIFIED |
| 3 | Expired session | UNVERIFIED |
| 4 | Network interruption | Static: shell/offline page served |
| 5 | API outage | Static: API bypasses SW; UI error handling not tested |
| 6 | SW update | Static: auto-activate + reload |
| 7 | Browser restart | UNVERIFIED |
| 8 | Mobile viewport | UNVERIFIED (earlier `MOBILE_E2E_AUDIT_2026-08.md` exists, stale) |
| 9 | Deep-linked report | UNVERIFIED |
| 10 | Logout with cached data | Static: P2 finding above |
| 11 | Multiple account switching | Static: P2 finding above |
| 12 | Slow network | UNVERIFIED |

To close: run a Playwright suite against the built `client/dist` covering the 12 scenarios (Chromium is
available in the cloud environment), including `navigator.serviceWorker` update and a two-account switch.
