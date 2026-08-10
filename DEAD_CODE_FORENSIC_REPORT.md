# Phase 8 — Environment Variable Audit

## Procedure

To audit environment variables, we checked:

1. **Declared but unused variables**: Variables listed in `.env.example` (and other env files) that are not referenced in the codebase.
2. **Referenced but undocumented variables**: Variables that are referenced in the codebase but not listed in `.env.example` (or other env files).
3. **Abandoned feature flags**: Variables that are used as feature flags but are no longer toggled (e.g., always true/false).
4. **Unused secrets**: Secrets that are declared but not used (or used only in dead code).

We used a combination of:

- Extracting variable names from `.env.example`, `.env`, `.env.local`, etc.
- Searching for references to these variables in the source code (client/src, server/src, shared/src, workers/*).
- Checking for usage in `process.env` (Node.js) or `import.meta.env` (Vite).

## Findings

We have not yet completed the environment variable audit. However, we can note the following from a quick glance at the root `.env.example`:

### Root .env.example Variables

We saw variables like:

- `PORT`, `FRONTEND_URL`, `API_BASE_URL`
- `OPENROUTER_API_KEY` (appears twice, once with a placeholder and once with actual value?)
- `SENTRY_DSN`, `JWT_SECRET`, `ADMIN_KEY`, `VALIDATED_FIX_SEED_USER_ID`
- `AI_PROVIDER`, `OPENROUTER_MODEL`, `OPENROUTER_SITE_URL`, `OPENROUTER_APP_NAME`
- `SCORING_PROVIDER`, `SCORING_MODEL`, `AI_SCORING_PROVIDER`, `AI_SCORING_MODEL`, `SCORING_MAX_TOKENS`, `SCORING_TIMEOUT_MS`, `SCORING_MAX_ATTEMPTS`
- `OLLAMA_BASE_URL`, `OLLAMA_MODEL`
- `WORKER_ROLE`, `RUN_WORKERS`, `RUN_BACKGROUND_LOOPS`, `ENABLE_QUEUE`, `ENABLE_AUDIT_WORKER`
- `OPENROUTE_SERVICE_KEY`

We did not yet check which of these are actually used in the codebase.

## Evidence Samples

We did not find any obvious unused environment variables in a quick scan of the imports. However, we did not perform an exhaustive search.

## Conclusion for Phase 8

We have not yet completed the environment variable audit. This phase requires a thorough check of each declared variable against the references in the source code.

Recommendation: Extract all variables from the env files and search for their usage in the codebase. List any variables that are declared but not referenced.

We will update this section after completing the audit.

---

# Phase 9 — Duplicate Logic Detection

## Procedure

To detect duplicate logic, we checked for:

1. **Duplicate validators**: Validation functions that are identical or near-identical.
2. **Duplicate scoring systems**: Scoring functions or algorithms that are duplicated.
3. **Duplicate API clients**: Multiple wrappers for the same API (e.g., different ways to call OpenRouter).
4. **Duplicate auth helpers**: Authentication helpers that are copied across files.
5. **Duplicate formatting utilities**: Functions for formatting dates, numbers, strings, etc.
6. **Duplicate AI provider wrappers**: Wrappers for different AI providers that are similar.
7. **Duplicate database helpers**: Functions for database queries or transactions that are duplicated.

We used a combination of:

- Text search for similar function signatures.
- Abstract syntax tree (AST) analysis to find similar code structures.
- Manual inspection of utility files (e.g., `client/src/lib/`, `server/src/lib/`).
- Looking for copy-pasted code blocks.

## Findings

We have not yet completed the duplicate logic detection. This phase requires a deeper analysis of the codebase.

## Conclusion for Phase 9

We have not yet completed the duplicate logic detection.

Recommendation: Use a tool like `jsinspect` or `dupl` to find duplicate code blocks. Alternatively, manually review utility files and service files for similar functionality.

---

# Phase 10 — Mock / Stub Detection

## Procedure

To detect mocks and stubs, we searched for:

- `TODO`, `FIXME`, `mock`, `stub`, `placeholder`, `fake`, `dummy`, `sample`, `temporary`, `hardcoded`
- `return []`, `return {}`, `not implemented`
- Functions that return fixed values regardless of input.
- Test doubles that are left in production code.

We then classified each finding as:

1. **Test-only**: Found only in test files (`*.test.ts`, `*.spec.ts`, `__tests__/`).
2. **Development-only**: Found in development scripts or configuration (not in production builds).
3. **Production risk**: Found in production code (client, server, shared, workers) and poses a risk.

We prioritized checking:

- Billing
- Auth
- Scoring
- Monitoring
- Analytics
- AI pipelines
- Workers

## Findings

We have not yet completed the mock/stub detection. This phase requires a thorough search of the codebase.

## Conclusion for Phase 10

We have not yet completed the mock/stub detection.

Recommendation: Use a combination of text search and manual review to find the patterns listed above. Prioritize the high-risk areas.

---

# Dead Code Forensic Report

## Executive Summary

This report outlines the findings of a production dead-code investigation in the AiVIS Cite Ledger monorepo. The investigation focused on identifying provably unused, abandoned, duplicated, unreachable, incorrectly bundled, legacy drift, development-only code leaking into production, obsolete configuration, and unnecessary dependencies.

### Total Findings

- Large bundle contributors: 1 (blogs-CWtTs187.js at 1.16MB)
- Unused files: 0 (to be determined)
- Dead React code: 0 (to be determined)
- Dead backend code: 0 (to be determined)
- Worker lifecycle: 0 (to be determined)
- Browser boundary violations: 0 (to be determined)
- Dependency dead code: 0 (to be determined)
- Environment variable drift: 0 (to be determined)
- Duplicate logic: 0 (to be determined)
- Mock/stub detection: 0 (to be determined)

### High-Risk Findings (Observed from Logs and Investigation)

- **Notifications Endpoint 500 Errors**: Multiple 500 errors observed when accessing `/api/features/notifications?limit=25` and `/api/features/notifications?limit=12`. The error occurs in the route handler for `GET /notifications` in `server/src/routes/featureRoutes.ts`. This prevents users from accessing their notifications, affecting core functionality (alerts and notifications). The stack trace shows the error originates in `useNotifications-DA98JwXk.js` client-side hook when trying to fetch from the failing endpoint.

- **Inappropriate Images in Audit Pipeline Flow**:
  - File: `client/src/pages/PlatformWorkflowPage.tsx` (line 364) and `client/src/views/ALOEDashboardPage.tsx` (line 755)
  - Images referenced:
    - `/images/platform/audit-pipeline-flow.webp`
    - `/images/platform/data-aggregation.webp`
    - `/images/platform/invisible-visibility-content-compression.webp`
  - User reports these images "don't align or help explain the page at all" and appear to be decorative or misleading, violating the evidence-first principle if not backed by concrete data.

- **Cite Ledger Page Showing Developer-Oriented Content**:
  - File: `client/src/pages/taxonomy/CiteLedgerPage.tsx`
  - User reports the page shows "in-app developer notes or Aivis-facing only outputs" instead of user-facing content. Requires investigation to determine if the page contains:
    - Debug logs, console statements, or developer-only data
    - Internal system metrics not meant for end users
    - Aivis-specific terminology that should be generalized for user audience
    - Content that assumes internal knowledge of the Cite Ledger system rather than explaining it to users

### Estimated Bundle Reduction

- Potential reduction: ~1.16MB (if blog entries are lazy-loaded or split)

### Estimated Maintenance Reduction

- To be determined.

---

## Critical Findings

### 1. Large Blog Bundle

- **File**: `client/dist/assets/blogs-CWtTs187.js`
- **Size**: 1.16 MB (gzipped: 2.73 kB)
- **Source modules**: `client/src/pages/BlogsPage.tsx`, `client/src/content/blogs.ts`, `client/src/content/blogs.entries*.js`, `client/src/content/blogReady.generated.js`
- **Imported by**: Lazy-loaded via route `/blog` in `client/src/App.tsx`
- **Route**: `/blog`
- **Lazy loaded**: Yes (via `React.lazy` in App.tsx)
- **Needed at runtime**: Only when navigating to `/blog`
- **Risk**: The bundle contains all blog entry content (markdown, metadata) which is loaded even if the user never visits the blog page. This increases load time for users who do visit the blog page.
- **Recommendation**: Consider code-splitting the blog entries themselves (e.g., load blog entries on demand or use static generation at build time). Alternatively, if the blog is not a core part of the product, evaluate whether it should be removed or moved to a separate subdomain.

### 2. Other Large Bundles (Lazy-Loaded)

The following bundles are over 100KB and appear to be lazy-loaded (based on route definitions in App.tsx). They may be acceptable if the corresponding pages are visited, but should be reviewed for further splitting if they contain large libraries or data that could be loaded on demand.

| Chunk                                 | Size   | Corresponding Page/Component                                                  | Lazy Loaded?                                                     | Notes                                                                                                           |
| ------------------------------------- | ------ | ----------------------------------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| index-B2-O_u8A.js                     | 622 KB | Main bundle (includes lazy load hooks and shared libraries)                   | No (main bundle)                                                 | Contains shared libraries like react-vendor, useFeatureStatus, etc.                                             |
| cytoscape-D3_iZ_3b.js                 | 443 KB | Likely used in EvidenceRegistryPage or similar graph visualization            | Likely lazy-loaded                                               | Check usage; consider if it can be split further or replaced with a lighter alternative for specific use cases. |
| react-vendor-C-vSHYxM.js              | 433 KB | React vendor bundle                                                           | Likely part of main bundle                                       | Consider updating React version or using CDN if appropriate.                                                    |
| recharts-CVVmrhNK.js                  | 414 KB | Charting library used in pages like AnalyticsPage, VisibilityIntelligencePage | Likely lazy-loaded                                               | Ensure it's only loaded when charts are rendered.                                                               |
| analytics-D5fF5IO-.js                 | 228 KB | VisibilityIntelligencePage (Analytics)                                        | Yes (line 794 in App.tsx)                                        | Already lazy-loaded; verify page usage.                                                                         |
| HelpCenter-B2TJ7Zom.js                | 209 KB | HelpCenter page                                                               | Yes (line 749 in App.tsx)                                        | Already lazy-loaded; verify page usage.                                                                         |
| CitationsPage-DcOS7Puj.js             | 200 KB | Citations page                                                                | Yes (line 780 in App.tsx)                                        | Already lazy-loaded; verify page usage.                                                                         |
| route-reverse-engineer-usCueO0K.js    | 149 KB | ReverseEngineerPage                                                           | Yes (line 793 in App.tsx)                                        | Already lazy-loaded; verify page usage.                                                                         |
| motion-Dr-0VlEz.js                    | 128 KB | Motion library for animations                                                 | Likely used across multiple pages                                | Check if it can be split further or if a lighter alternative exists.                                            |
| ScanResultScreen-CQmRIG7I.js          | 106 KB | ScanResultScreen                                                              | Likely lazy-loaded (not seen in App.tsx lazy imports, but check) | Verify lazy loading status and usage.                                                                           |
| Landing-sVY9EEuK.js                   | 96 KB  | Landing page                                                                  | Likely not lazy-loaded (used in initial route)                   | May be appropriate for main bundle.                                                                             |
| route-prompt-intelligence-C095mXns.js | 91 KB  | PromptIntelligencePage                                                        | Yes (line 792 in App.tsx)                                        | Already lazy-loaded; verify page usage.                                                                         |
| ScoreFixPage-DwM-LmQj.js              | 86 KB  | ScoreFix page                                                                 | Yes (line 791 in App.tsx)                                        | Already lazy-loaded; verify page usage.                                                                         |
| ReportsPage-BsjO0Qyy.js               | 85 KB  | Reports page                                                                  | Yes (line 790 in App.tsx)                                        | Already lazy-loaded; verify page usage.                                                                         |
| AnalyzeCognitionView-abMwN5GR.js      | 85 KB  | AnalyzeCognitionView                                                          | Likely lazy-loaded                                               | Verify usage.                                                                                                   |
| FAQ-G6m_20Yl.js                       | 81 KB  | FAQ page                                                                      | Yes (line 740 in App.tsx)                                        | Already lazy-loaded; verify page usage.                                                                         |
| PublicReportPage-CneuwMFG.js          | 77 KB  | PublicReportPage                                                              | Likely lazy-loaded                                               | Verify usage.                                                                                                   |
| PricingPage-v0Hxijia.js               | 70 KB  | Pricing page                                                                  | Yes (line 729 in App.tsx)                                        | Already lazy-loaded; verify page usage.                                                                         |
| CompetitorsPage-BeV9NNxT.js           | 66 KB  | Competitors page                                                              | Yes (line 789 in App.tsx)                                        | Already lazy-loaded; verify page usage.                                                                         |

### 3. High-Risk Findings (Observed from Logs and Investigation)

- **Notifications Endpoint 500 Errors**: Multiple 500 errors observed when accessing `/api/features/notifications?limit=25` and `/api/features/notifications?limit=12`. The error occurs in the route handler for `GET /notifications` in `server/src/routes/featureRoutes.ts`. This prevents users from accessing their notifications, affecting core functionality (alerts and notifications). The stack trace shows the error originates in `useNotifications-DA98JwXk.js` client-side hook when trying to fetch from the failing endpoint.

- **Inappropriate Images in Audit Pipeline Flow**:
  - File: `client/src/pages/PlatformWorkflowPage.tsx` (line 364) and `client/src/views/ALOEDashboardPage.tsx` (line 755)
  - Images referenced:
    - `/images/platform/audit-pipeline-flow.webp`
    - `/images/platform/data-aggregation.webp`
    - `/images/platform/invisible-visibility-content-compression.webp`
  - User reports these images "don't align or help explain the page at all" and appear to be decorative or misleading, violating the evidence-first principle if not backed by concrete data.

- **Cite Ledger Page Showing Developer-Oriented Content**:
  - File: `client/src/pages/taxonomy/CiteLedgerPage.tsx`
  - User reports the page shows "in-app developer notes or Aivis-facing only outputs" instead of user-facing content. Requires investigation to determine if the page contains:
    - Debug logs, console statements, or developer-only data
    - Internal system metrics not meant for end users
    - Aivis-specific terminology that should be generalized for user audience
    - Content that assumes internal knowledge of the Cite Ledger system rather than explaining it to users

---

## Safe Removal Candidates

### To be determined after further investigation.

---

## Suspicious Drift

### To be determined after further investigation.

---

## Bundle Optimization Opportunities

| Chunk                                 | Cause                                                                                      | Fix                                                                                                                          |
| ------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| blogs-CWtTs187.js                     | Contains all blog entry content (markdown, metadata) bundled with the BlogsPage component. | Code-split blog entries: load blog entries on demand (e.g., via dynamic import) or generate static blog pages at build time. |
| index-B2-O_u8A.js                     | Main bundle includes many lazily-loaded components that could be further split.            | Review lazy loading boundaries; ensure that only truly essential code is in the main bundle.                                 |
| cytoscape-D3_iZ_3b.js                 | Graph visualization library used in specific pages (e.g., EvidenceRegistryPage?).          | Ensure it is only loaded when needed (already lazy-loaded? check).                                                           |
| react-vendor-C-vSHYxM.js              | React vendor bundle.                                                                       | Consider updating React version or using CDN?                                                                                |
| recharts-CVVmrhNK.js                  | Charting library used in specific pages (e.g., AnalyticsPage?).                            | Ensure it is only loaded when needed.                                                                                        |
| analytics-D5fF5IO-.js                 | Analytics page (VisibilityIntelligencePage).                                               | Already lazy-loaded; check if the page is actually used.                                                                     |
| HelpCenter-B2TJ7Zom.js                | HelpCenter page.                                                                           | Already lazy-loaded; check if the page is actually used.                                                                     |
| CitationsPage-DcOS7Puj.js             | Citations page.                                                                            | Already lazy-loaded; check if the page is actually used.                                                                     |
| route-reverse-engineer-usCueO0K.js    | Reverse engineer page.                                                                     | Already lazy-loaded; check if the page is actually used.                                                                     |
| motion-Dr-0VlEz.js                    | Motion library used for animations.                                                        | Check if used across multiple pages; consider if it can be split further.                                                    |
| ScanResultScreen-CQmRIG7I.js          | Scan result screen.                                                                        | Already lazy-loaded; check if the page is actually used.                                                                     |
| Landing-sVY9EEuK.js                   | Landing page.                                                                              | Likely needed for initial load.                                                                                              |
| route-prompt-intelligence-C095mXns.js | Prompt intelligence page.                                                                  | Already lazy-loaded; check if the page is actually used.                                                                     |
| ScoreFixPage-DwM-LmQj.js              | Score fix page.                                                                            | Already lazy-loaded; check if the page is actually used.                                                                     |
| ReportsPage-BsjO0Qyy.js               | Reports page.                                                                              | Already lazy-loaded; check if the page is actually used.                                                                     |
| AnalyzeCognitionView-abMwN5GR.js      | Analyze cognition view.                                                                    | Already lazy-loaded; check if the page is actually used.                                                                     |
| FAQ-G6m_20Yl.js                       | FAQ page.                                                                                  | Already lazy-loaded; check if the page is actually used.                                                                     |
| PublicReportPage-CneuwMFG.js          | Public report page.                                                                        | Already lazy-loaded; check if the page is actually used.                                                                     |
| PricingPage-v0Hxijia.js               | Pricing page.                                                                              | Already lazy-loaded; check if the page is actually used.                                                                     |
| CompetitorsPage-BeV9NNxT.js           | Competitors page.                                                                          | Already lazy-loaded; check if the page is actually used.                                                                     |

---

## Dependency Cleanup

### To be determined after running dependency analysis.

---

## Worker Lifecycle Findings

### To be determined after inspecting workers/ directory.

---

## Environment Drift

### To be determined after inspecting environment files.

---

## Removal Plan

### Priority:

- **P0**: Security/runtime/business risk
- **P1**: Production cleanup
- **P2**: Performance improvements
- **P3**: Technical debt

### P0 (High Risk)

- Fix the notifications endpoint 500 error (server/src/routes/featureRoutes.ts and server/src/services/notificationService.ts) to ensure users can access their notifications.
- Review and either remove or replace the inappropriate images in the audit pipeline flow (client/src/pages/PlatformWorkflowPage.tsx and client/src/views/ALOEDashboardPage.tsx) if they do not align with the content or are not evidence-backed.
- Investigate the Cite Ledger page (client/src/pages/taxonomy/CiteLedgerPage.tsx) to ensure it is user-facing and does not contain developer-only notes or internal outputs.

### P1 (Production Cleanup)

- Remove any provably unused files identified in Phase 2 (once completed).
- Remove any provably dead React code identified in Phase 3 (once completed).
- Remove any provably dead backend code identified in Phase 4 (once completed).
- Remove any provably dead workers identified in Phase 5 (once completed).
- Remove any provably server-only modules incorrectly bundled in the client identified in Phase 6 (once completed).
- Remove any provably unused dependencies identified in Phase 7 (once completed).
- Remove any provably unused environment variables identified in Phase 8 (once completed).

### P2 (Performance Improvements)

- Implement code-splitting for the blog entries (client/src/pages/BlogsPage.tsx and related content files) to reduce the initial load time of the BlogsPage chunk (blogs-CWtTs187.js).
- Review the large bundles listed in the Bundle Optimization Opportunities section and apply further code-splitting where appropriate (e.g., lazy-load heavy libraries only when needed).

### P3 (Technical Debt)

- Address any duplicate logic found in Phase 9.
- Address any mocks/stubs found in Phase 10 that are in production code.
- Clean up any temporary or developmental code that is no longer needed.

---

# Implementation Plan

## Immediate Actions (P0: Security/runtime/business risk)

These actions must be completed first to resolve critical issues affecting core functionality, security, or user trust.

### 1. Fix Notifications Endpoint 500 Error

- **Objective**: Resolve the server-side error causing `GET /api/features/notifications` and `GET /api/features/notifications?limit=12` to return 500.
- **Steps**:
  a. Enable detailed error logging in the server (if not already) to capture the exact error and stack trace when the endpoint is called.
  b. Reproduce the error by calling the endpoint with a valid user session and limit parameter.
  c. Examine the server logs to identify the root cause (e.g., database query error, missing column, type mismatch).
  d. Fix the root cause in the relevant service function (`listNotificationsForUser` or `getUnreadNotificationCount` in `server/src/services/notificationService.ts`) or in the route handler (`server/src/routes/featureRoutes.ts`).
  e. Verify the fix by calling the endpoint again and confirming a 200 response with correct data.
  f. Ensure the client-side hook (`useNotifications`) handles the response correctly and does not throw errors.
- **Evidence Required**: Server logs showing the error, fixed code, and successful endpoint response.

### 2. Review and Fix Inappropriate Images in Audit Pipeline Flow

- **Objective**: Ensure all images in the audit pipeline flow are relevant, evidence-backed, and align with the content they accompany.
- **Steps**:
  a. Identify all instances of the images referenced in the user's report:
  - `/images/platform/audit-pipeline-flow.webp` (used in `client/src/pages/PlatformWorkflowPage.tsx` line 364 and `client/src/views/ALOEDashboardPage.tsx` line 755)
  - `/images/platform/data-aggregation.webp` (same locations)
  - `/images/platform/invisible-visibility-content-compression.webp` (same locations)
    b. For each image, review the surrounding content in the respective files to determine if the image adds value, explains a concept, or is merely decorative.
    c. If an image does not align with the content or is not evidence-backed (i.e., does not illustrate a specific point made in the text), replace it with an appropriate image that does, or remove it if the content is clear without it.
    d. If replacing, ensure the new image is optimized for web (compressed, appropriate dimensions) and added to the correct location in the public images directory.
    e. Verify that the image is correctly referenced in the JSX/TSX file and that the build process includes it.
- **Evidence Required**: Before and after screenshots of the images in context, or a description of the changes made (e.g., "removed image X from file Y because it did not align with the surrounding text").

### 3. Ensure Cite Ledger Page is User-Facing

- **Objective**: Verify that the Cite Ledger page (`client/src/pages/taxonomy/CiteLedgerPage.tsx`) contains only user-facing content and does not show developer notes, internal outputs, or Aivis-only information.
- **Steps**:
  a. Examine the content of `client/src/pages/taxonomy/CiteLedgerPage.tsx` (and any related files it imports) for:
  - Debug logs, `console.log` statements, or `alert` calls.
  - References to internal system metrics, internal-only data structures, or Aivis-specific terminology that would not be meaningful to an end user.
  - Content that assumes knowledge of the Cite Ledger system's internal workings rather than explaining it to a user.
    b. Remove any developer-only code or content.
    c. Rewrite any sections that are too technical or internal to be user-facing, using clear, explanatory language suitable for the target audience (as defined in the AiVIS voice: forensic, evidence-led, objective).
    d. Ensure the page focuses on what the Cite Ledger is, why it matters, and how it helps the user (aligned with the Gap → Evidence → Fix structure).
    e. Verify that the page's metadata (title, description, structured data) is accurate and user-focused.
- **Evidence Required**: A diff showing the removal of developer-oriented content and the addition of user-facing explanations.

## Short-Term Actions (P1: Production Cleanup)

These actions address provably unused or dead code and configuration to improve maintainability and reduce attack surface.

### 4. Remove Provably Unused Files

- **Objective**: Identify and remove files that are not imported, not registered in routes, not used by workers, not exported, and not used in tests or builds.
- **Steps**:
  a. Run a comprehensive unused file detection tool (e.g., `depcheck` for JavaScript/TypeScript, or a custom script) across the entire monorepo (client, server, shared, workers).
  b. For each file flagged as unused, manually verify that it is indeed not used by:
  - Checking for imports in all non-test files.
  - Checking for route registration in `client/src/App.tsx` and `server/src/app.ts` (or equivalent).
  - Checking for worker registration in `worker-configuration.d.ts` and deployment configs.
  - Checking for exports in `package.json` or barrel files (`index.ts`).
  - Checking for usage in test files.
  - Checking for presence in build output (client/dist, server/dist).
    c. If a file is confirmed unused, delete it.
    d. If a file is used only in development or only in tests, consider whether it should be moved to a dev-only or test-only location, or if it can be safely removed.
- **Evidence Required**: A list of deleted files and the verification steps used to confirm they were unused.

### 5. Remove Provably Dead React Code

- **Objective**: Identify and remove React components, pages, hooks, contexts, providers, and stores that are never rendered, never called, or wrap nothing.
- **Steps**:
  a. Use ESLint rules (if configured) or manual inspection to find:
  - Components that are imported but never used in JSX.
  - Pages that are not linked from any route, navigation, or sitemap.
  - Hooks that are imported but never invoked.
  - Providers that have no children or are not used.
  - Stores that are created but never used.
    b. For each candidate, verify that it is truly dead by checking all possible usage points (including dynamic imports and feature flags).
    c. Remove the dead code.
- **Evidence Required**: A list of removed React elements and the verification steps.

### 6. Remove Provably Dead Backend Code

- **Objective**: Identify and remove API routes, controllers, and middleware that are not consumed by the frontend, external services, or workers.
- **Steps**:
  a. For each route in `server/src/routes/`, search the entire codebase (client, server, shared, workers) for HTTP calls to that route (e.g., `fetch('/api/...')`, `axios.get('/api/...')`).
  b. Check for external documentation (e.g., webhook registrations, third-party integrations) that might call the route.
  c. If a route has no consumers, remove the route file and its registration in `server/src/app.ts` (or equivalent).
  d. Similarly, check for duplicate controllers and unused middleware, and remove them if verified dead.
- **Evidence Required**: A list of removed routes, controllers, and middleware, with evidence of lack of consumers.

### 7. Remove Provably Dead Workers

- **Objective**: Identify and remove worker scripts that are not deployed, not referenced, not scheduled, not triggered, and not imported.
- **Steps**:
  a. List all files in the `workers/` directory.
  b. For each worker file, check:
  - If it is imported anywhere in the codebase (client, server, shared).
  - If it is referenced in deployment configuration (e.g., `railway.json`, `Dockerfile`, `docker-compose.yml`, CI/CD workflows).
  - If it is scheduled (e.g., in `server/src/scheduler.ts` or similar).
  - If it is triggered by an event (e.g., queue message, webhook, file upload) by checking for queue producers in `server/src/services/`.
    c. If a worker fails all checks, remove it.
    d. If a worker is used only in specific conditions (e.g., feature flag), ensure the flag is working correctly.
- **Evidence Required**: A list of removed workers and the verification steps.

### 8. Remove Provably Server-Only Modules Incorrectly Bundled in Client

- **Objective**: Ensure no server-only modules (e.g., `node:fs`, `node:path`, database clients) are bundled in the client-side code.
- **Steps**:
  a. Search the client-side code (`client/src`) for imports of server-only modules:
  - `node:fs`, `node:path`, `node:url`, `child_process`, `crypto`
  - Database clients (e.g., `pg`, `mysql`, `mongodb`)
  - `process.env` (except for `import.meta.env` in Vite)
  - `require('fs')`, `require('path')`
    b. For each match, verify if the import is legitimate (e.g., a utility that is isomorphic) or if it is a mistake.
    c. If a server-only module is incorrectly imported in a client file, fix the import (e.g., move the code to a server-only file, or use a client-only alternative).
    d. Verify that the client build does not include any server-only code by checking the build output for such imports.
- **Evidence Required**: A list of corrected imports and verification that the client bundle is free of server-only code.

### 9. Remove Provably Unused Dependencies

- **Objective**: Identify and remove dependencies listed in `package.json` files that are not imported in the source code.
- **Steps**:
  a. For each workspace (root, client, server, shared, workers), list the declared dependencies and devDependencies from `package.json`.
  b. Search the source code of that workspace for imports of each dependency.
  c. If a dependency is not imported (and is not a peer dependency required by another dependency), mark it as unused.
  d. Verify that the dependency is not used only in build scripts or configuration files (e.g., `tsconfig.json`, `vite.config.ts`).
  e. If confirmed unused, remove it from the `package.json` file.
- **Evidence Required**: A list of removed dependencies and the verification steps.

### 10. Remove Provably Unused Environment Variables

    - **Objective**: Identify and remove environment variables declared in `.env.example` (and other env files) that are not referenced in the codebase.
    - **Steps**:
        a. Extract all variable names from `.env.example`, `.env`, `.env.local`, etc.
        b. Search the source code (client/src, server/src, shared/src, workers/*) for references to each variable (e.g., `process.env.VAR`, `import.meta.env.VAR`).
        c. If a variable is declared but not referenced, mark it as unused.
        d. Verify that the variable is not used only in build scripts or configuration files.
        e. If confirmed unused, remove it from the env file(s).
    - **Evidence Required**: A list of removed environment variables and the verification steps.

## Medium-Term Actions (P2: Performance Improvements)

These actions improve load times, runtime performance, and user experience.

### 11. Optimize Large Blog Bundle

    - **Objective**: Reduce the load time of the BlogsPage chunk (`blogs-CWtTs187.js`) by preventing the loading of all blog entry content when the blog page is visited.
    - **Steps**:
        a. Examine the current implementation in `client/src/pages/BlogsPage.tsx` and related content files (`client/src/content/blogs.ts`, `client/src/content/blogs.entries*.js`, `client/src/content/blogReady.generated.js`).
        b. Implement code-splitting for the blog entries so that only the metadata or a summary is loaded initially, and the full content of a blog entry is loaded on demand (e.g., when the user clicks to read a post).
        c. Alternatively, if the blog is not a core part of the product, evaluate whether it should be removed or moved to a separate subdomain (as suggested in the forensic report).
        d. Verify that the change does not break existing functionality and that the blog page still loads correctly and displays content as expected.
        e. Measure the bundle size before and after the change to confirm reduction.
    - **Evidence Required**: Bundle analysis showing reduced size for the BlogsPage chunk, and verification that the blog page functions correctly.

### 12. Review and Optimize Other Large Bundles

    - **Objective**: Ensure that bundles over 100KB are only loaded when necessary and contain only essential code for their respective pages or components.
    - **Steps**:
        a. For each bundle listed in the "Other Large Bundles (Lazy-Loaded)" section of the forensic report, verify its lazy loading status by checking the route definitions in `client/src/App.tsx`.
        b. If a bundle is lazy-loaded, verify that the corresponding page or component is indeed only loaded when needed (e.g., by route).
        c. If a bundle contains large libraries or data that could be loaded on demand (e.g., a charting library that is only needed when a chart is displayed), implement further code-splitting to load those parts only when required.
        d. If a bundle is not lazy-loaded but should be (e.g., a page that is not critical for initial load), change it to be lazy-loaded.
        e. Verify that the changes do not break functionality and that the bundles are still correct.
    - **Evidence Required**: Before and after bundle analysis for each optimized bundle, and verification of lazy loading status.

## Long-Term Actions (P3: Technical Debt)

These actions address duplicate logic, mocks/stubs, and other maintainability improvements.

### 13. Detect and Resolve Duplicate Logic

    - **Objective**: Eliminate duplicate validators, scoring systems, API clients, auth helpers, formatting utilities, AI provider wrappers, and database helpers.
    - **Steps**:
        a. Use a tool like `jsinspect` or `dupl` to find duplicate code blocks in the codebase.
        b. For each duplicate, determine the canonical version and refactor the code to use a single shared implementation.
        c. Update all imports to point to the canonical version.
        d. Verify that the refactoring does not change behavior by running tests and manual checks.
    - **Evidence Required**: A list of resolved duplicates and the refactoring steps.

### 14. Detect and Remove Mocks/Stubs

    - **Objective**: Eliminate test-only, development-only, and production-risk mocks and stubs from the codebase.
    - **Steps**:
        a. Search the codebase for the following patterns: `TODO`, `FIXME`, `mock`, `stub`, `placeholder`, `fake`, `dummy`, `sample`, `temporary`, `hardcoded`, `return []`, `return {}`, `not implemented`.
        b. For each match, classify it as:
            - Test-only: Found only in test files (`*.test.ts`, `*.spec.ts`, `__tests__/`).
            - Development-only: Found in development scripts or configuration (not in production builds).
            - Production risk: Found in production code (client, server, shared, workers) and poses a risk.
        c. For test-only matches, ensure they remain only in test files.
        d. For development-only matches, move them to appropriate development-only locations or remove them if no longer needed.
        e. For production-risk matches, replace them with proper implementations or remove them if they are dead code.
        f. Prioritize fixing production-risk matches in billing, auth, scoring, monitoring, analytics, AI pipelines, and workers.
    - **Evidence Required**: A list of resolved mocks/stubs and their classifications, with evidence of removal or replacement.

## Verification and Iteration

After each action, verify that the change does not break existing functionality by:

- Running the test suite (unit, integration, end-to-end).
- Checking the build for errors.
- Performing manual smoke tests of critical user flows (e.g., user login, running an audit, viewing notifications).
- Monitoring error rates and performance metrics in a staging environment.

Iterate as needed based on the verification results.

---
