# AiVIS Extension Integration Architecture

## Decision

The platform remains the source of truth. The browser extension is a lightweight capture and activation surface.

- **Platform (authoritative):** identity, entitlements, audit execution, ledger commit, registry derivation, watch history, reports, ScoreFix, billing.
- **Extension (lightweight):** active-tab inspection, local signal preview, quick actions that submit work to platform APIs.

This preserves one deterministic evidence system and prevents product split-brain.

## Product Boundary

### Platform-owned capabilities

- Workspace identity and role boundaries (workspace member vs platform owner).
- Full `/api/analyze` execution pipeline and queue orchestration.
- Immutable `citation_ledger` writes and derived `visibility_registry` metrics.
- Scheduled monitoring, report history, and canonical share links.
- ScoreFix automation lifecycle and billing/tier enforcement.

### Extension-owned capabilities

- Extract fast page signals from active tab (title/meta/canonical/H1/schema counts/link counts).
- Show a local, clearly labeled preview (non-canonical).
- Trigger canonical actions on platform:
  - Save/watch URL.
  - Start full audit.
  - Send finding context for ScoreFix intake.

## API surface (platform-first)

Add extension-facing endpoints under authenticated API routes:

- `GET /api/extension/session`
  - Returns workspace session snapshot and canonical tier.
- `POST /api/extension/page-snapshot`
  - Accepts lightweight page signal payload and stores traceable snapshot metadata.
- `POST /api/extension/start-audit`
  - Starts canonical audit lifecycle through existing server pipeline.
- `POST /api/extension/watch-url`
  - Creates/updates monitored URL in platform watch system.
- `GET /api/extension/watchlist`
  - Returns workspace watch URLs and latest status summary.

### API constraints

- Endpoint handlers must use existing authentication middleware and canonical tier checks from shared contracts.
- URL and payload fields must pass existing sanitization + external URL safety validation.
- No scoring truth is generated in extension endpoints; canonical scoring comes only from ledger/registry flows.

## Data integrity requirements

- Extension preview output is **advisory only** and must be labeled as local/quick signal.
- Any persistent metric shown as score/visibility must resolve to audit outputs keyed by `scan_id`.
- Extension should pass traceability fields (`source: extension`, `tab_url`, timestamps) for reproducible downstream attribution.

## Packaging strategy

Keep extension code as a separate app/package, but in the same monorepo for shared contracts:

```txt
client/
server/
shared/
extension/
```

Or equivalent workspace mapping under existing `apps/*` and `packages/*` layout, provided shared types remain single-source.

## v1 scope (recommended)

**AiVIS Visibility Lens v1**

- Chrome popup only (active tab).
- Local page signal extraction.
- “Run full audit in AiVIS”.
- “Watch this URL”.
- “Send to ScoreFix”.
- Session-aware connection to platform.

Non-goal for v1: autonomous scheduling inside extension. Scheduling remains in backend runtime.

## Why this architecture

- Maintains one truth engine (ledger/registry) and one entitlement system.
- Avoids duplicate auth, storage, scoring, and audit history stacks.
- Converts extension usage directly into platform actions and monetized workflows.
- Preserves deterministic, reproducible evidence model required by AiVIS system rules.
