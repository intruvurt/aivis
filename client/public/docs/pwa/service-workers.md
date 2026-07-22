---
title: Service Worker & PWA registration
description: How AiVIS registers and ships the service worker safely in production.
---

This project ships a production service worker and manifest from the client static assets so the site can function as a PWA and provide offline fallbacks.

Where the files live

- Service worker: `client/public/sw.js`
- Web manifest: `client/public/manifest.webmanifest`
- Safe registration helper: `client/src/lib/pwa/registerServiceWorker.ts`

How registration is wired

1. The app invokes the safe registration helper during boot in `client/src/main.tsx`:

```ts
import { registerServiceWorkerSafe } from './lib/pwa/registerServiceWorker.js';
// ... later during startup
registerServiceWorkerSafe();
```

1. The helper itself performs production-only checks, avoids registering in crawler/headless contexts, and auto-applies updates by messaging the waiting worker to `SKIP_WAITING` so users receive updated assets immediately.

Why this approach

- Avoids registering the SW during prerendering or when crawlers (Googlebot, Web Rendering Service) execute the page — that can surface console warnings in GSC.
- Avoids failures in constrained embedded webviews or private browsing modes by swallowing non-production errors.
- Auto-apply of waiting SW avoids stale chunk-pinned blank-screen issues on mobile PWAs.

How to verify locally (build + static server)

1. Build the client (Windows):

```powershell
npm.cmd --prefix client run build
```

1. Serve the built `dist` directory locally and verify `sw.js` and `manifest.webmanifest` are available at the site root. Example using `serve`:

```powershell
npx.cmd serve client/dist -l 5173
# then in another shell
curl -I http://localhost:5173/sw.js
curl -I http://localhost:5173/manifest.webmanifest
```

1. Open the site `http://localhost:5173` in a browser and check DevTools → Application → Service Workers to confirm the worker registered. On production the worker is only registered when `import.meta.env.PROD` is true (the built site).

Notes

- The registration helper explicitly skips known crawler user-agents to avoid false-positives in Google Search Console.
- If you need to test registration without building, run a dev server and set `import.meta.env.PROD=true` in the Vite config or use a temporary local build — but prefer an actual build to match production behavior.

If you'd like, I can add a small CI check that verifies `client/dist/sw.js` and `client/dist/manifest.webmanifest` exist after the client build step.
